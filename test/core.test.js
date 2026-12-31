import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { environmentHost, host, selection, task, titleHost } from './host.js'
import { answerOf } from '../src/gate.js'
import { tools, validate } from '../src/tools.js'
import { operations } from '../src/core.js'
import { PREFERENCES_MAX_BYTES, readPreferences, withPreferencesLock, writePreferences } from '../src/local.js'
const id = { sessionId: 's' }
// 临时目录树：返回新建子目录的原始路径，派发匹配时由 core 解析为物理路径。
function tree(t) {
  const root = mkdtempSync(join(tmpdir(), 'whale port-tree-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return (...parts) => {
    const dir = join(root, ...parts)
    mkdirSync(dir, { recursive: true })
    return dir
  }
}
const physical = realpathSync
const noCreate = (h) => { h.ctx.sessionController.create = () => assert.fail('不应创建会话') }
// 等待派发被拒绝并返回错误对象，便于检查 workspaces 属性。
async function refused(promise, pattern) {
  const error = await promise.then(() => assert.fail('应当拒绝派发'), (e) => e)
  assert.match(error.message, pattern)
  return error
}
const { cwd: ignored, ...withoutCwd } = task
test('DSH 0.3 workspaces 返回 workspaceId/workspaceTitle/workspacePath/sessionCount、省略附加目录，按 cwd 派发回执附带 workspaceId', async () => {
  const h = host(), api = operations(h.ctx)
  assert.deepEqual(api.workspaces(), [{ workspaceId: 'w', workspaceTitle: undefined, workspacePath: task.cwd, sessionCount: 1 }])
  h.ctx.workspaceRegistry.archivedSessionIds = ['s']
  assert.equal(api.workspaces()[0].sessionCount, 0)
  h.ctx.workspaceRegistry.archivedSessionIds = []
  assert.equal((await api.dispatch(task)).workspaceId, 'w')
})
test('DSH 0.4 workspaces 列出主目录、始终附带剔除主目录并去重的附加目录数组，sessionCount 排除已归档会话', () => {
  const extra = join(task.cwd, 'a')
  const h = environmentHost(['/', { path: task.cwd, additional: [task.cwd, extra, extra], sessionIds: ['s1', 's2', 'gone'], title: 'Main' }],
    { archivedSessionIds: ['gone'] })
  assert.deepEqual(operations(h.ctx).workspaces(), [
    { workspaceId: 'w0', workspaceTitle: 'Project 0', workspacePath: '/', workspaceAdditionalDirectories: [], sessionCount: 0 },
    { workspaceId: 'w1', workspaceTitle: 'Main', workspacePath: task.cwd, workspaceAdditionalDirectories: [extra], sessionCount: 2 },
  ])
})
test('dispatch 按 workspaceId 精确派发并返回 workspaceId，未知 ID 报错且不创建会话', async () => {
  const h = environmentHost(['/', task.cwd]), created = []
  h.ctx.sessionController.create = (request) => {
    created.push(request)
    return { sessionId: 's' }
  }
  const api = operations(h.ctx)
  for (const workspaceId of ['w0', 'w1']) assert.equal((await api.dispatch({ ...withoutCwd, workspaceId })).workspaceId, workspaceId)
  assert.deepEqual(created, [{ workspaceId: 'w0' }, { workspaceId: 'w1' }])
  assert.equal('workspaces' in (await refused(api.dispatch({ ...withoutCwd, workspaceId: 'nope' }), /^Unknown DSH workspaceId\.$/)), false)
  assert.equal(created.length, 2)
})
test('validate 与 core 都要求 dispatch 的 cwd 与 workspaceId 二选一', async () => {
  for (const args of [{ ...task, workspaceId: 'w1' }, withoutCwd])
    assert.throws(() => validate('dispatch', args), /Specify exactly one of cwd and workspaceId\.$/)
  validate('dispatch', task)
  validate('dispatch', { ...withoutCwd, workspaceId: 'w1' })
  const h = environmentHost([task.cwd])
  noCreate(h)
  const api = operations(h.ctx)
  for (const args of [{ ...task, workspaceId: 'w0' }, withoutCwd])
    await refused(api.dispatch(args), /^Specify exactly one of cwd and workspaceId\.$/)
  assert.equal(h.prompts.length, 0)
})
test('core 层互斥按 undefined 判断、空字符串不能绕过；存在的普通文件作为 cwd 视为无效目录', async (t) => {
  const make = tree(t), h = environmentHost(['/', task.cwd])
  noCreate(h)
  const api = operations(h.ctx)
  for (const patch of [{ cwd: '', workspaceId: 'w1' }, { cwd: task.cwd, workspaceId: '' }])
    await refused(api.dispatch({ model: task.model, prompt: 'go', ...patch }), /^Specify exactly one of cwd and workspaceId\.$/)
  // 普通文件是有效的物理路径但不是目录，按无效 cwd 报错且不附带候选。
  const file = join(make('files'), 'note.txt')
  writeFileSync(file, 'x')
  assert.equal('workspaces' in (await refused(api.dispatch({ ...task, cwd: file }), /^Provide an absolute existing directory path for cwd\.$/)), false)
  assert.equal(h.prompts.length, 0)
})
test('唯一 main-exact 工作区直接派发并返回 workspaceId，不受父级工作区干扰', async (t) => {
  const make = tree(t), parent = make('parent'), child = make('parent', 'child'), created = []
  const h = environmentHost([parent, child])
  h.ctx.sessionController.create = (request) => {
    created.push(request)
    return { sessionId: 's' }
  }
  assert.equal((await operations(h.ctx).dispatch({ ...task, cwd: child })).workspaceId, 'w1')
  assert.deepEqual(created, [{ workspaceId: 'w1' }])
  assert.equal(h.prompts.length, 1)
})
test('多个工作区共享主目录时拒绝派发、不创建会话，并按优先级与就近顺序全量返回候选（不截断）', async (t) => {
  const make = tree(t), shared = make('shared'), root = dirname(shared), deeper = make('deeper', 'nest')
  // 25 个共享主目录的工作区、一个以根目录为主目录的祖先、一个以根目录为附加目录的工作区，以及一个无关工作区。
  const h = environmentHost([...Array.from({ length: 25 }, () => shared), root, { path: deeper, additional: [root] }, make('unrelated')])
  noCreate(h)
  const error = await refused(operations(h.ctx).dispatch({ ...task, cwd: shared }),
    /^Multiple DSH workspaces share this main directory\. Retry with workspaceId\.$/)
  assert.deepEqual(error.workspaces.map((w) => [w.workspaceId, w.match, w.matchedDirectory]), [
    ...Array.from({ length: 25 }, (_, i) => ['w' + i, 'main-exact', physical(shared)]),
    ['w25', 'main-ancestor', physical(root)],
    ['w26', 'additional-ancestor', physical(root)],
  ])
  assert.equal(h.prompts.length, 0)
})
test('子目录命中时按就近顺序召回祖先工作区，同级深度相同保持注册表顺序', async (t) => {
  const make = tree(t), a = make('a'), b = make('a', 'b'), c = make('a', 'b', 'c'), target = make('a', 'b', 'c', 'd')
  const h = environmentHost([a, c, b])
  noCreate(h)
  const api = operations(h.ctx)
  const error = await refused(api.dispatch({ ...task, cwd: target }),
    /^No DSH workspace uses this path as its main directory\. Review matching workspaces and retry with workspaceId\.$/)
  assert.deepEqual(error.workspaces.map((w) => [w.workspaceId, w.match]), [['w1', 'main-ancestor'], ['w2', 'main-ancestor'], ['w0', 'main-ancestor']])
  // 两个工作区以同一目录为附加目录时深度相同，保持注册表顺序。
  const shared = make('shared'), inside = make('shared', 'x'), twin = make('twin')
  const ties = environmentHost([{ path: make('p0'), additional: [shared] }, { path: make('p1'), additional: [shared] }, twin])
  noCreate(ties)
  const tied = await refused(operations(ties.ctx).dispatch({ ...task, cwd: inside }), /Review matching workspaces/)
  assert.deepEqual(tied.workspaces.map((w) => [w.workspaceId, w.match, w.matchedDirectory]),
    [['w0', 'additional-ancestor', physical(shared)], ['w1', 'additional-ancestor', physical(shared)]])
})
test('同工作区多目录命中只保留最高优先级，优先级高于就近，候选对象字段完整', async (t) => {
  const make = tree(t), root = dirname(make('a')), a = make('a'), deep = make('a', 'b', 'c', 'd'), target = make('a', 'b', 'c', 'd', 'e')
  // w0 同时命中主目录祖先（远）与附加目录祖先（近），保留 main-ancestor；w1 的主目录祖先更近排在前。
  const h = environmentHost([{ path: root, additional: [deep] }, a, { path: make('other'), additional: [make('a', 'b')], sessionIds: ['x'] }])
  noCreate(h)
  const error = await refused(operations(h.ctx).dispatch({ ...task, cwd: target }), /Review matching workspaces/)
  assert.deepEqual(error.workspaces, [
    { workspaceId: 'w1', workspaceTitle: 'Project 1', workspacePath: a, workspaceAdditionalDirectories: [], match: 'main-ancestor', matchedDirectory: physical(a), sessionCount: 0 },
    { workspaceId: 'w0', workspaceTitle: 'Project 0', workspacePath: root, workspaceAdditionalDirectories: [deep], match: 'main-ancestor', matchedDirectory: physical(root), sessionCount: 0 },
    { workspaceId: 'w2', workspaceTitle: 'Project 2', workspacePath: make('other'), workspaceAdditionalDirectories: [make('a', 'b')], match: 'additional-ancestor', matchedDirectory: physical(make('a', 'b')), sessionCount: 1 },
  ])
  // 同工作区同时命中附加目录精确与主目录祖先时，去重保留 additional-exact。
  const base = make('base'), exact = make('base', 'x', 'y')
  const dedup = environmentHost([{ path: base, additional: [exact] }, make('base', 'x')])
  noCreate(dedup)
  const error2 = await refused(operations(dedup.ctx).dispatch({ ...task, cwd: exact }), /Review matching workspaces/)
  assert.deepEqual(error2.workspaces.map((w) => [w.workspaceId, w.match, w.matchedDirectory]),
    [['w0', 'additional-exact', physical(exact)], ['w1', 'main-ancestor', physical(make('base', 'x'))]])
})
test('路径段边界防误判、无覆盖与非绝对或不存在的 cwd 报错且不附带 workspaces', async (t) => {
  const make = tree(t), ab = make('a', 'b'), bc = make('a', 'bc')
  const h = environmentHost([ab, make('elsewhere')])
  noCreate(h)
  const api = operations(h.ctx)
  const bare = /^No DSH workspace covers this path\. Register the directory in DSH or run workspaces to inspect available workspaces\.$/
  assert.equal('workspaces' in (await refused(api.dispatch({ ...task, cwd: bc }), bare)), false)
  assert.equal('workspaces' in (await refused(api.dispatch({ ...task, cwd: make('uncovered', 'deep') }), bare)), false)
  const invalid = /^Provide an absolute existing directory path for cwd\.$/
  for (const cwd of ['relative/path', join(ab, 'missing')])
    assert.equal('workspaces' in (await refused(api.dispatch({ ...task, cwd }), invalid)), false)
  assert.equal(h.prompts.length, 0)
})
test('DSH 0.3 候选省略 workspaceAdditionalDirectories 但仍含 matchedDirectory 与 sessionCount', async () => {
  const h = host()
  h.ctx.workspaceRegistry.list = () => [{ id: 'w', path: task.cwd, sessionIds: ['s'] }, { id: 'w2', path: task.cwd, title: 'Second', sessionIds: [] }]
  noCreate(h)
  const error = await refused(operations(h.ctx).dispatch(task), /Multiple DSH workspaces share this main directory/)
  assert.deepEqual(error.workspaces, [
    { workspaceId: 'w', workspaceTitle: undefined, workspacePath: task.cwd, match: 'main-exact', matchedDirectory: physical(task.cwd), sessionCount: 1 },
    { workspaceId: 'w2', workspaceTitle: 'Second', workspacePath: task.cwd, match: 'main-exact', matchedDirectory: physical(task.cwd), sessionCount: 0 },
  ])
})
test('新建与续用只更改会话模型，并保留原文', async () => {
  const h = host(),
    api = operations(h.ctx)
  assert.equal((await api.dispatch(task)).sessionId, 's')
  assert.deepEqual(h.agent.model.current(), selection)
  assert.equal(h.prompts[0].content[0].text, task.prompt)
  h.finish()
  await api.resume({ ...id, prompt: '继续' })
  assert.equal(h.prompts[1].sessionId, 's')
})
test('未匹配、强度错误、解析或会话回退都不能发送', async () => {
  const h = host(),
    api = operations(h.ctx)
  for (const patch of [{ cwd: '/' }, { model: 'x/y' }, { effort: 'low' }])
    await assert.rejects(api.dispatch({ ...task, ...patch }))
  h.ctx.llm.resolveCallConfig = () => ({ ...selection, model: 'other' })
  await assert.rejects(api.dispatch(task))
  h.ctx.llm.resolveCallConfig = (m) => m
  h.agent.model.current = () => ({ ...selection, reasoningEffort: 'low' })
  await assert.rejects(api.dispatch(task))
  assert.equal(h.prompts.length, 0)
})
test('主回合结束仍等后代、Workflow，交互中断等待，失败不返回旧结果', async () => {
  const h = host(),
    api = operations(h.ctx, { poll: 5, grace: 12 })
  h.finish()
  h.children.push({ kind: 'child', id: 'child', activity: 'running' })
  assert.equal((await api.wait({ ...id, timeoutMs: 20 })).status, 'timeout')
  h.children[0].activity = 'inactive'
  h.jobs.push({ owner: 'child', kind: 'workflow', status: 'running' })
  assert.equal((await api.status(id)).status, 'running')
  h.state.pendingInput = ['approval']
  assert.equal((await api.wait(id)).status, 'input-required')
  h.state.pendingInput = []
  h.jobs.length = 0
  assert.equal((await api.wait(id)).reply, '结果')
  h.finish('error')
  assert.equal((await api.result(id)).status, 'failed')
})
test('主回合、队列、子代理提问和稳定期唤醒', async () => {
  const h = host(),
    api = operations(h.ctx, { poll: 3, grace: 25 })
  h.finish()
  h.state.running = true
  assert.equal((await api.status(id)).status, 'running')
  h.state.running = false
  h.state.queue.push({ placement: 'queued' })
  await assert.rejects(api.resume({ ...id, prompt: '新任务' }))
  h.state.queue = []
  h.children.push({ kind: 'child', id: 'child', activity: 'running' })
  h.pending.push({ agentId: 'child', event: 'user-questions/request' })
  assert.equal((await api.wait(id)).status, 'input-required')
  h.children[0].activity = 'inactive'
  h.pending.length = 0
  setTimeout(() => h.finish('aborted'), 10)
  assert.equal((await api.wait(id)).reason, 'aborted')
})
test('认证默认强度，无法确认时不派发', async () => {
  const h = host(),
    api = operations(h.ctx)
  const opts = { ...task, effort: undefined }
  h.ctx.llm.resolveModelInfo = () => ({ reasoning: { defaultEffort: 'max', efforts: [{ id: 'max' }] } })
  await assert.rejects(api.dispatch(opts))
  h.ctx.llm.resolveCallConfig = () => selection
  assert.deepEqual((await api.dispatch(opts)).selection, selection)
})
test('冷读已释放的 Workflow，失败和未结算不能沿用启动回复', async () => {
  const h = host()
  const api = operations(h.ctx)
  h.state.active = false
  const job = { owner: 's', kind: 'workflow', jobId: 'flow-1', startedAt: Date.now() }
  h.add('turn/start', { turn: 1 })
  h.add('job/registered', job)
  h.add('assistant/message', { turn: 1, message: { content: [{ type: 'text', text: '后台已启动' }] } })
  h.add('turn/end', { turn: 1, reason: { kind: 'completed' } })
  assert.equal((await api.result(id)).status, 'unknown')
  h.add('job/settled', { ...job, status: 'failed' })
  assert.equal((await api.result(id)).status, 'failed')
  h.finish()
  assert.equal((await api.result(id)).status, 'completed')
})
test('根回合模型错误与 Workflow 失败或未知并发时保留完整错误', async () => {
  const quota = { code: 'QUOTA', message: 'quota exhausted', status: 429 }
  const childErr = { code: 'RATE_LIMIT', message: 'child failed', status: 429 }
  const job = { owner: 's', kind: 'workflow', jobId: 'flow-err', startedAt: Date.now() }

  // 根存活且同时存在根终态与子代理终态内存错误：保留完整 error，runtimeErrors 去重仅剩子代理错误。
  const live = titleHost()
  const liveApi = operations(live.ctx)
  const child = live.childAgent('child')
  live.add('turn/start', { turn: 1 })
  live.add('job/registered', job)
  live.add('job/settled', { ...job, status: 'failed' })
  live.add('turn/end', { turn: 1, reason: { kind: 'error', error: quota } })
  live.fire('turn/end', { reason: { kind: 'error', error: childErr } }, child.session)
  live.fire('turn/end', { reason: { kind: 'error', error: quota } })
  const liveRes = await liveApi.result(id)
  assert.equal(liveRes.status, 'failed')
  assert.equal(liveRes.reason, 'error')
  assert.deepEqual(liveRes.error, quota)
  assert.equal(liveRes.runtimeErrors?.length, 1)
  assert.equal(liveRes.runtimeErrors[0].sessionId, 'child')
  assert.equal(liveRes.runtimeErrors[0].isSubagent, true)
  assert.deepEqual(liveRes.runtimeErrors[0].error, childErr)

  // 根 Agent 已释放冷读：Workflow 未结算、failed、killed 时均完整返回根回合 error。
  for (const settled of [undefined, 'failed', 'killed']) {
    const cold = titleHost()
    const coldApi = operations(cold.ctx)
    cold.add('turn/start', { turn: 1 })
    cold.add('job/registered', job)
    if (settled) cold.add('job/settled', { ...job, status: settled })
    cold.add('turn/end', { turn: 1, reason: { kind: 'error', error: quota } })
    cold.release()
    cold.agents.delete('s')
    const res = await coldApi.result(id)
    assert.equal(res.status, 'failed')
    assert.equal(res.reason, 'error')
    assert.deepEqual(res.error, quota)
    assert.equal(res.runtimeErrors, undefined)
  }
})
test('外部子代理和占用中的启动槽位仍阻止完成', async () => {
  const h = host(),
    api = operations(h.ctx)
  h.finish()
  h.children.push({ kind: 'child', id: 'ext', mode: 'external', activity: 'inactive' })
  h.ctx.subagents.capacityOf = () => ({ running: 1 })
  assert.equal((await api.status(id)).status, 'running')
  h.children.push({ kind: 'diagnostic', id: 'bad' })
  h.state.pendingInput.push('question')
  assert.deepEqual((await api.status(id)).activeChildren, [])
})
test('区分归档、撤回、旁支和子代理，冷读释放观察句柄', async () => {
  const h = host(),
    api = operations(h.ctx)
  const header = h.agent.session.header
  const resume = () => api.resume({ ...id, model: task.model, prompt: '继续' })
  h.ctx.workspaceRegistry.archivedSessionIds.push('s')
  await assert.rejects(resume(), /archived/)
  assert.equal(h.agent.model.current(), undefined)
  h.ctx.workspaceRegistry.archivedSessionIds = []
  header.parentSession = 'old'
  header.origin = 'rewind'
  await resume()
  delete header.origin
  await resume()
  h.state.running = true
  for (const origin of ['side', 'subagent']) {
    header.origin = origin
    await assert.rejects(resume(), /top-level/)
    await assert.rejects(api.wait(id), /top-level/)
  }
  h.ctx.agents.get = () => undefined
  let disposed = false
  h.ctx.sessionQuery.observeSession = () => ({
    header,
    [Symbol.dispose]() {
      disposed = true
    },
  })
  await assert.rejects(api.result(id), /top-level/)
  assert.ok(disposed)
  assert.equal(h.prompts.length, 2)
})
test('稳定回合短等待可直接返回，长回合不能漏判 Workflow', async () => {
  const h = host(),
    api = operations(h.ctx)
  h.finish()
  for (const r of h.events) r.event.time -= 10000
  assert.equal((await api.wait({ ...id, timeoutMs: 100 })).status, 'completed')
  const all = h.events
  h.ctx.sessionController.events = ({ maxMessages }) => ({
    records: all.slice(-maxMessages),
    cursor: h.state.cursor,
  })
  h.add('turn/start', { turn: 2 })
  for (let i = 0; i < 40; i++)
    h.add('assistant/message', { turn: 2, message: { content: [{ type: 'text', text: '长回合' }] } })
  h.add('turn/end', { turn: 2, reason: { kind: 'completed' } })
  h.jobs.push({ kind: 'workflow', owner: 's', status: 'killed', startedAt: Date.now() })
  assert.equal((await api.status(id)).status, 'failed')
})
test('只取本回合未中断的有效文本，空白不能作为结果', async () => {
  const h = host()
  const api = operations(h.ctx)
  const message = (content, interrupted = false) =>
    h.add('assistant/message', { turn: 2, message: { content }, interrupted })
  const end = () => h.add('turn/end', { turn: 2, reason: { kind: 'completed' } })
  h.finish()
  h.add('turn/start', { turn: 2 })
  message([{ type: 'text', text: '\n ' }])
  end()
  assert.equal((await api.result(id)).status, 'unknown')
  h.events.pop()
  message([{ type: 'text', text: '  原文' }, { type: 'text', text: '\n' }])
  message([{ type: 'text', text: '中断' }], true)
  message([{ type: 'thinking' }])
  end()
  assert.equal((await api.result(id)).reply, '  原文\n')
})

test('查询和切换会话权限，显式标题按宿主回执判断截断', async () => {
  const h = titleHost(), api = operations(h.ctx, { grace: 0 })
  assert.equal((await api.permissions()).defaultPreset, 'read-only')
  const result = await api.dispatch({ ...task, permission: 'workspace-write', title: '鱼'.repeat(30) })
  assert.equal(result.title, '[WPort] ' + '鱼'.repeat(24))
  assert.equal(result.titleTruncated, true)
  assert.equal(result.permission, 'workspace-write')
  assert.equal((await api.permissions(id)).current.preset, result.permission)
  for (const name of ['status', 'wait', 'result']) assert.equal((await api[name](id)).permission, result.permission)
  const next = { ...id, prompt: '继续', title: ' [WPort]检查\n  结果 ', permission: 'auto' }
  h.state.running = true
  await assert.rejects(api.resume(next))
  h.state.running = false
  const receipt = await api.resume(next)
  assert.equal(receipt.title, '[WPort]检查 结果')
  assert.equal(receipt.titleTruncated, false)
  await api.resume(next)
  assert.deepEqual(h.changes, ['workspace-write', 'auto'])
  assert.equal((await api.permissions()).defaultPreset, 'read-only')
  api.dispose()
})

test('无权限服务仍校验顶层会话，非法参数与改名失败均拒发', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'whale-noperm-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const h = titleHost(), api = operations(h.ctx)
  for (const patch of [{ permission: 'custom' }, { permission: 'unknown' }, { title: '\0' }, { client: ' ' }])
    await assert.rejects(api.dispatch({ ...task, ...patch }))
  delete h.ctx.get
  assert.deepEqual(
    await api.permissions(id, undefined, { preferencesFile: join(dir, 'preferences.md') }),
    { available: false, defaultPreset: null, options: [], preferencesVersion: null },
  )
  await assert.rejects(api.dispatch({ ...task, permission: 'auto' }))
  h.ctx.sessionController.rename = () => { throw Error('rename failed') }
  await assert.rejects(api.dispatch({ ...task, title: '任务' }), /s .*rename failed/)
  delete h.ctx.sessionController.rename
  await assert.rejects(api.dispatch({ ...task, title: '任务' }))
  h.agent.session.header.origin = 'side'
  await assert.rejects(api.permissions(id))
  assert.equal(h.prompts.length, 0)
  api.dispose()
})

test('短任务结束后仍等待摘要，收到后立即补前缀', async t => {
  const h = titleHost(), api = operations(h.ctx, { fallbackMs: 1000 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.emit('fallback', '截断')
  h.emit('turn/end')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(h.titles, [])
  h.emit('provider', '完整摘要')
  await Promise.resolve()
  assert.deepEqual(h.titles, ['[WPort] 完整摘要'])
})

test('自动标题优先摘要，用户改名、释放与卸载均取消补写', async () => {
  const h = titleHost(), api = operations(h.ctx, { fallbackMs: 5 })
  const tick = () => new Promise(resolve => setTimeout(resolve, 15))
  for (const kind of ['provider', 'turn/end', 'timeout', 'user', 'disposed', 'unload']) {
    await api.dispatch(task)
    h.emit('fallback', '初稿')
    h.emit('fallback', '短标题')
    if (kind === 'provider' || kind === 'user') h.emit(kind, '摘要')
    if (kind === 'turn/end') h.emit(kind)
    if (kind === 'timeout') {
      await Promise.resolve()
      assert.equal(h.titles.length, 2)
    }
    if (kind === 'disposed') h.listeners.get('session/disposed')(h.agent.session)
    if (kind === 'unload') api.dispose()
    await tick()
  }
  assert.deepEqual(h.titles, ['[WPort] 摘要', '[WPort] 短标题', '[WPort] 短标题'])
  assert.equal(h.listeners.size, 0)
})

test('仅在空闲续用且权限变化时通知审批服务，custom 只能读取', async () => {
  const h = titleHost()
  const calls = []
  const approval = { setPolicy: (agent, policy) => calls.push([agent.session.preset, policy]) }
  const commands = {
    async execute(agent, command, attachments, signal) {
      assert.equal(agent, h.agent)
      assert.equal(command, '/permission auto')
      assert.deepEqual(attachments, [])
      assert.ok(signal instanceof AbortSignal)
      h.presets.set(agent.session, 'auto')
      approval.setPolicy(agent, h.presets.resolve('auto').approval)
      return { result: { kind: 'success' } }
    },
  }
  h.ctx.get = key => ({ approval, commands, permissionPresets: h.presets })[key]
  const api = operations(h.ctx)
  await api.dispatch({ ...task, permission: 'read-only' })
  h.agent.session.preset = 'custom'
  assert.deepEqual((await api.permissions(id)).current, { ...id, preset: 'custom' })
  const next = { ...id, prompt: '继续', permission: 'auto' }
  h.state.pendingInput.push({})
  await assert.rejects(api.resume(next))
  h.state.pendingInput.pop()
  await api.resume(next)
  await api.resume(next)
  assert.deepEqual(calls, [['auto', 'ask']])
  assert.deepEqual(h.changes, ['read-only', 'auto'])
  api.dispose()
})

test('续用切换权限失败时不提前通知审批服务，也不发送任务', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  const calls = []
  const services = {
    permissionPresets: h.presets,
    approval: { setPolicy: () => calls.push('policy') },
    commands: { execute: async (_, command) => {
      calls.push(command)
      return { result: { kind: 'error', text: 'sandbox veto' } }
    } },
  }
  h.ctx.get = key => services[key]
  const resume = () => api.resume({ ...id, prompt: '继续', permission: 'auto' })
  await assert.rejects(resume(), /sandbox veto/)
  services.commands.execute = async () => undefined
  await assert.rejects(resume(), /permission/i)
  assert.deepEqual(h.changes, [])
  delete services.commands
  const resolve = h.presets.resolve
  h.presets.resolve = name => {
    if (name === 'auto') calls.push('resolve')
    return resolve(name)
  }
  h.presets.set = async () => { calls.push('set'); throw Error('auto denied') }
  await assert.rejects(resume(), /auto denied/)
  assert.deepEqual(calls, ['/permission auto', 'resolve', 'set'])
  assert.equal(h.presets.current(h.agent.session), 'read-only')
  assert.equal(h.prompts.length, 1)
})

test('客户端前缀只在新建或改名时要求有效短名，失败时不创建也不发送', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  h.agent.model.select(selection)
  const create = t.mock.method(h.ctx.sessionController, 'create')
  const error = { message: 'Client name is required when the Client title prefix is enabled. Pass client (for example "Codex" or "Claude").' }
  const resume = { ...id, prompt: '继续' }
  for (const titlePrefixParts of [['client'], ['whaleport', 'client']]) {
    const settings = { titlePrefixEnabled: true, titlePrefixParts }
    const count = h.prompts.length
    for (const patch of [{}, { client: '[]' }, { client: ' ' }, { title: '任务' }])
      await assert.rejects(api.dispatch({ ...task, ...patch }, undefined, settings), error)
    await assert.rejects(api.resume({ ...resume, title: '改名' }, undefined, settings), error)
    assert.equal(create.mock.callCount(), 0)
    assert.equal(h.prompts.length, count)
    assert.equal((await api.resume(resume, undefined, settings)).sessionId, 's')
    assert.equal(h.prompts.length, count + 1)
  }
  for (const settings of [{ titlePrefixParts: ['tool'] }, { titlePrefixEnabled: false, titlePrefixParts: ['client'] }]) {
    await assert.rejects(api.dispatch({ ...task, client: ' ' }, undefined, settings), /Missing or invalid client/)
    assert.equal((await api.dispatch(task, undefined, settings)).sessionId, 's')
  }
})

test('标题分片按固定顺序组合并避免重复完整前缀', async () => {
  const api = operations(titleHost().ctx)
  const check = async (titlePrefixParts, expected, client, title = '任务', source = 'cli') => {
    const result = await api.dispatch({ ...task, client, title }, undefined, { titlePrefixParts, source })
    assert.equal(result.title, expected)
  }
  await check(['whaleport'], '[WPort] 任务')
  await check(['tool'], '[HTTP] 任务', undefined, '任务', 'http')
  await check(['client', 'whaleport'], '[WPort][Codex] 任务', 'Codex')
  await check(['tool', 'whaleport'], '[WPort][CLI] 任务')
  await check(['tool', 'client'], '[Codex][MCP] 任务', '[Codex]', '任务', 'mcp')
  const all = ['tool', 'client', 'whaleport', 'tool']
  await check(all, '[WPort][Codex][CLI] 任务', 'Codex')
  await check(all, '[WPort][Codex][CLI]任务', 'Codex', '[WPort][Codex][CLI]任务')
  api.dispose()
})

test('关闭前缀时不追踪，客户端短名按字节截取，已有前缀不重复写入', async () => {
  const h = titleHost(), api = operations(h.ctx)
  await api.dispatch(task, undefined, { titlePrefixEnabled: false })
  h.emit('provider', '摘要')
  await api.dispatch(task)
  h.emit('provider', ' [WPort]摘要')
  await Promise.resolve()
  assert.deepEqual(h.titles, [])
  await api.dispatch({ ...task, client: ' [鲸鱼鲸鱼鲸鱼] ' }, undefined, { titlePrefixMode: 'client' })
  h.emit('provider', '摘要')
  await Promise.resolve()
  assert.deepEqual(h.titles, ['[鲸鱼鲸鱼鲸] 摘要'])
  api.dispose()
})

test('独占审批、子树唤醒、原子结算与桌面归属', async () => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5000 })
  const request = h.listeners.get('approval/request')
  let calls = 0
  const next = () => ++calls
  assert.equal(await request({ agent: h.agent }, next), 1)
  assert.equal((await api.dispatch(task)).interactionMode, 'whaleport')
  h.state.running = true
  const waiting = api.wait({ ...id, timeoutMs: 500 })
  await new Promise(resolve => setTimeout(resolve, 15))
  const agent = { id: 'child', session: { id: 'child', header: { origin: 'subagent', parentSession: 's' },
    snapshotEvents: () => [{ type: 'tool/call', data: { callId: 'c', arguments: 'x'.repeat(2000) } }] } }
  const result = request({ agent, toolName: 'bash', callId: 'c', reason: 'write', displayReason: { en: 'Write' } }, next)
  const snapshot = await waiting
  assert.equal(snapshot.status, 'input-required')
  const [item] = snapshot.pendingDetails
  assert.equal(item.isSubagent, true)
  const childApproval = { agentId: 'child', event: 'approval/request' }
  assert.deepEqual(snapshot.pending, [childApproval])
  h.children.push({ kind: 'child', id: 'child', activity: 'inactive' })
  h.pending.push(childApproval)
  assert.deepEqual((await api.status(id)).pending, [childApproval])
  h.pending.pop()
  assert.equal(item.displayReason.en, 'Write')
  assert.match(item.toolArgumentsPreview, /^x{1500}.*truncated/)
  const action = { ...id, interactionId: item.interactionId, decision: 'allow-once' }
  h.agents.set('other', { id: 'other', session: { id: 'other', header: { cwd: process.cwd() } } })
  await assert.rejects(api.respond({ ...action, sessionId: 'other' }), /belong/)
  await assert.rejects(api.respond({ ...action, custom: 'yes' }))
  const both = await Promise.allSettled([api.respond(action), api.respond(action)])
  assert.deepEqual(both.map(x => x.status), ['fulfilled', 'rejected'])
  assert.equal(await result, 'allowed-once')
  assert.equal(calls, 1)
  h.state.running = false
  assert.equal((await api.resume({ ...id, prompt: 'go', interactionMode: 'desktop' })).interactionMode, 'desktop')
  assert.equal(await request({ agent }, next), 2)
  h.pending.push({ agentId: 's', event: 'approval/request' })
  assert.equal((await api.result(id)).pendingDetails[0].answerableRemotely, false)
  await assert.rejects(api.respond(action), /DSH interface for this instance/)
})

test('停服时尚未完成的提交不会重新开启接管', async () => {
  const h = titleHost(), api = operations(h.ctx)
  const sending = api.dispatch(task)
  api.releaseInteractions()
  assert.equal((await sending).status, 'accepted')
  assert.equal((await api.status(id)).interactionMode, undefined)
  await api.dispatch(task)
  const started = Promise.withResolvers(), receipt = Promise.withResolvers()
  h.ctx.sessionController.prompt = () => {
    started.resolve()
    return receipt.promise
  }
  const failed = api.resume({ ...id, prompt: '继续', interactionMode: 'desktop' })
  await started.promise
  api.releaseInteractions()
  receipt.resolve({ accepted: false })
  await assert.rejects(failed, /did not confirm/)
  assert.equal((await api.status(id)).interactionMode, undefined)
  api.dispose()
})

test('计划评审、批量问答、后台投影与单向转交', async () => {
  const h = titleHost(), api = operations(h.ctx, { grace: 0 })
  await api.dispatch(task)
  const question = { id: 'q', question: 'OK?', detail: 'plan', options: [{ label: 'No' }, { label: 'Yes' }],
    intent: { kind: 'plan-review', approve: 'Yes' } }
  const ask = h.listeners.get('user-questions/request')
  const args = { agent: h.agent, questions: [question] }
  const plan = ask(args, assert.fail)
  const review = await api.status(id)
  const [detail] = review.pendingDetails
  assert.equal(detail.kind, 'plan-review')
  assert.deepEqual(review.pending, ['question'])
  const target = { ...id, interactionId: detail.interactionId }
  await assert.rejects(api.respond({ ...target, selected: ['unknown'] }))
  await api.respond({ ...target, approve: false, feedback: 'revise' })
  assert.deepEqual(await plan, { answers: [{ id: 'q', selected: ['No'], custom: 'revise' }] })
  const questions = [{ id: 'a', question: 'A?' }, { id: 'b', question: 'B?' }]
  h.active.push({ state: 'continued', callId: 'late', questions }, { state: 'open', callId: 'early', questions })
  const late = { ...id, callId: 'late' }
  h.state.running = true
  assert.equal((await api.status(id)).status, 'running')
  h.state.running = false
  h.finish()
  for (const read of [api.status, api.wait, api.result]) {
    const snapshot = await read(id)
    assert.equal(snapshot.status, 'completed')
    assert.equal(snapshot.reply, '结果')
    assert.deepEqual(snapshot.pending, [])
    assert.deepEqual(snapshot.pendingDetails.map(d => [d.source, d.callId]), [['continued', 'late']])
  }
  assert.equal((await api.resume({ ...id, prompt: '继续' })).status, 'accepted')
  h.state.pendingInput.push('question')
  assert.deepEqual((await api.status(id)).pending, ['question'])
  h.state.pendingInput.pop()
  await assert.rejects(api.respond({ ...late, cancel: true }), /continued/)
  await assert.rejects(api.respond({ ...late, custom: 'x' }))
  const answers = questions.map(({ id }) => ({ id, custom: id }))
  await assert.rejects(api.respond({ ...late, answers: [answers[0], answers[0]] }))
  await api.respond({ ...late, answers })
  assert.deepEqual(h.replies[0].answer.answers, answers.map(a => ({ ...a, selected: [] })))
  h.active.length = 0
  const desktop = Promise.withResolvers()
  let calls = 0
  const handed = ask(args, () => { calls++; return desktop.promise })
  const action = { ...id, interactionId: (await api.status(id)).pendingDetails[0].interactionId, handoffToDesktop: true }
  assert.equal((await api.respond(action)).status, 'handed-off')
  await assert.rejects(api.respond(action))
  api.dispose()
  desktop.resolve({ answers })
  assert.deepEqual(await handed, { answers })
  assert.equal(calls, 1)
})

test('异步事件页和异步快照均在首次等待返回时提供审批预览', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5000 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.state.running = true
  h.add('tool/call', { callId: 'c', arguments: 'preview' })
  const records = async () => {
    await new Promise(resolve => setTimeout(resolve, 20))
    return h.events
  }
  h.ctx.sessionController.events = async () => ({ records: await records() })
  for (const snapshot of [undefined, records]) {
    h.agent.session.snapshotEvents = snapshot
    if (snapshot) h.ctx.sessionController.events = assert.fail
    const waiting = api.wait({ ...id, timeoutMs: 1000 })
    await new Promise(resolve => setImmediate(resolve))
    const pending = h.listeners.get('approval/request')({ agent: h.agent, callId: 'c' }, assert.fail)
    const [item] = (await waiting).pendingDetails
    assert.equal(item.toolArgumentsPreview, 'preview')
    await api.respond({ ...id, interactionId: item.interactionId, decision: 'reject' })
    assert.equal(await pending, 'rejected')
  }
})

test('PTC 子调用审批可提取并截断对象参数预览', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5000 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.state.running = true
  const longCommand = 'echo ' + 'x'.repeat(1600)
  h.add('tool/ptc-dispatch-start', { subCallId: 'call_p:ptc:1', name: 'bash', arguments: { command: longCommand } })
  h.agent.session.snapshotEvents = () => h.events
  const pending = h.listeners.get('approval/request')({ agent: h.agent, toolName: 'bash', callId: 'call_p:ptc:1' }, assert.fail)
  const [item] = (await api.status(id)).pendingDetails
  assert.match(item.toolArgumentsPreview, /^\{.*"command":"echo x+ \[truncated\]$/)
  assert.equal(item.toolArgumentsPreview.length, 1500 + ' [truncated]'.length)
  await api.respond({ ...id, interactionId: item.interactionId, decision: 'reject' })
  assert.equal(await pending, 'rejected')
})

test('预览查询失败或无响应仍可读取和结算审批', { timeout: 1500 }, async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  const controller = new AbortController()
  let lookup
  h.ctx.sessionController.events = (_, signal) => {
    lookup = signal
    return new Promise(() => {})
  }
  const cancelled = h.listeners.get('approval/request')({
    agent: h.agent, callId: 'c', signal: controller.signal,
  }, assert.fail)
  assert.equal(lookup.aborted, false)
  controller.abort()
  assert.equal(lookup.aborted, true)
  assert.equal(await cancelled, 'cancelled')
  for (const events of [async () => { throw Error('offline') }, () => new Promise(() => {})]) {
    h.ctx.sessionController.events = events
    const pending = h.listeners.get('approval/request')({ agent: h.agent, callId: 'c' }, assert.fail)
    const [item] = (await api.status(id)).pendingDetails
    assert.equal(item.toolArgumentsPreview, undefined)
    await api.respond({ ...id, interactionId: item.interactionId, decision: 'allow-once' })
    assert.equal(await pending, 'allowed-once')
  }
})

test('计划审查区分用户取消、信号中止和插件卸载', async () => {
  const h = titleHost(), api = operations(h.ctx)
  await api.dispatch(task)
  const ask = h.listeners.get('user-questions/request')
  const questions = [{ id: 'q', question: '?', intent: { kind: 'plan-review', approve: 'Yes' } }]
  for (const action of ['cancel', 'abort', 'dispose']) {
    const controller = new AbortController()
    const pending = ask({ agent: h.agent, questions, signal: controller.signal }, assert.fail)
    const [item] = (await api.status(id)).pendingDetails
    assert.equal(item.kind, 'plan-review')
    if (action === 'cancel') await api.respond({ ...id, interactionId: item.interactionId, cancel: true })
    else if (action === 'abort') controller.abort()
    else api.dispose()
    await assert.rejects(pending, {
      name: 'UserQuestionError',
      code: action === 'cancel' ? 'ASK_CANCELLED' : 'ASK_ABORTED',
      message: action === 'cancel' ? 'Question cancelled.' : 'Question aborted.',
    })
  }
})

test('预览异常不阻塞，取消和卸载释放全部挂起项', async () => {
  const h = titleHost(), api = operations(h.ctx)
  await api.dispatch(task)
  h.agent.session.snapshotEvents = () => { throw Error('preview') }
  const approval = h.listeners.get('approval/request'), ask = h.listeners.get('user-questions/request')
  for (const when of ['before', 'during', 'dispose']) {
    const controller = new AbortController()
    if (when === 'before') controller.abort()
    const req = { agent: h.agent, signal: controller.signal, callId: 'c', questions: [{ id: 'q', question: '?' }] }
    const a = approval(req, assert.fail)
    const b = assert.rejects(ask(req, assert.fail), { name: 'UserQuestionError', code: 'ASK_ABORTED' })
    const snapshot = await api.status(id)
    const expected = when === 'before' ? [] : ['approval', 'question']
    assert.deepEqual(snapshot.pendingDetails.map(item => item.kind), expected)
    assert.deepEqual(snapshot.pending, expected)
    if (when === 'dispose') api.dispose()
    else controller.abort()
    assert.equal(await a, 'cancelled')
    await b
    assert.equal((await api.status(id)).pendingDetails.length, 0)
  }
  assert.equal(h.listeners.size, 0)
})

test('respond 严格校验定位、互斥、嵌套参数类型和枚举', () => {
  const target = { ...id, interactionId: 'i' }
  for (const input of [
    { ...id, decision: 'reject' }, { ...target, callId: 'c', approve: true }, target,
    { ...target, approve: 'false' }, { ...target, decision: 'allowed-once' },
    { ...target, cancel: false }, { ...target, approve: true, feedback: 'x' },
    { ...target, handoffToDesktop: true, approve: false }, { ...target, selected: ['a', 'a'] },
    { ...target, selected: [] }, { ...target, answers: [{ id: 'q' }] },
    { ...target, answers: [{ id: 'q', selected: [1] }] },
    { ...target, answers: [{ id: 'q', custom: 'x', extra: 'x' }] },
  ]) assert.throws(() => validate('respond', input))
  assert.throws(() => validate('dispatch', { ...task, interactionMode: 'auto' }))
  validate('respond', { ...target, approve: false })
})

test('多题逐项核对 ID、选项与单选限制，后台题不允许移交或工具裁决', () => {
  const questions = [
    { id: 'a', options: [{ label: 'A' }, { label: 'B' }] },
    { id: 'b', options: [{ label: 'C' }] },
  ]
  const a = { id: 'a', selected: ['A'] }, b = { id: 'b', selected: ['C'] }
  for (const answers of [[a], [a, { ...b, id: 'c' }], [a, { ...b, selected: ['A'] }],
    [{ ...a, selected: ['A', 'B'] }, b]])
    assert.throws(() => answerOf(questions, { answers }))
  assert.deepEqual(answerOf(questions, { answers: [b, a] }), { answers: [b, a] })
  const target = { ...id, callId: 'late' }
  for (const action of [{ decision: 'reject' }, { handoffToDesktop: true }, { answers: [a, a] },
    { answers: [{ ...a, selected: ['A', 'A'] }] }, { answers: [{ id: 'a', custom: ' ' }] }])
    assert.throws(() => validate('respond', { ...target, ...action }))
})

test('权限题只接受精确标签，后台不可用时报错，阻塞题可主动取消', async () => {
  const h = titleHost(), api = operations(h.ctx)
  await api.dispatch(task)
  const ask = h.listeners.get('user-questions/request')
  const questions = [{
    id: 'q', question: 'Allow?', options: [{ label: 'Allow' }, { label: 'Deny' }],
    intent: { kind: 'approval', approve: 'Allow', reject: 'Deny' },
  }]
  const approval = ask({ agent: h.agent, questions }, assert.fail)
  const target = { ...id, interactionId: (await api.status(id)).pendingDetails[0].interactionId }
  for (const answer of [{ selected: ['allow'] }, { custom: 'Allow' }, { selected: ['Allow', 'Deny'] },
    { answers: [{ id: 'wrong', selected: ['Allow'] }] }, { approve: false, feedback: 'x' }])
    await assert.rejects(api.respond({ ...target, ...answer }))
  await api.respond({ ...target, approve: true })
  assert.deepEqual(await approval, { answers: [{ id: 'q', selected: ['Allow'] }] })
  const timed = ask({ agent: h.agent, questions: [{ id: 'q', question: '?' }], wait: { callId: 'c', timed: true } }, assert.fail)
  const [item] = (await api.result(id)).pendingDetails
  assert.equal(item.timed, true)
  assert.equal(item.callId, 'c')
  await api.respond({ ...id, interactionId: item.interactionId, cancel: true })
  await assert.rejects(timed, { code: 'ASK_CANCELLED' })
  h.active.push({ state: 'continued', questions: [{ id: 'q', question: '?' }], callId: 'c' })
  delete h.ctx.userQuestions
  await assert.rejects(api.respond({ ...id, callId: 'c', custom: 'x' }), /unavailable/)
  delete h.ctx.sessionController.projections
  assert.deepEqual((await api.status(id)).pendingDetails, [])
})

test('子代理归属与工具参数回退，转交保留桌面拒绝结果', async () => {
  const h = titleHost(), api = operations(h.ctx)
  await api.dispatch(task)
  h.ctx.subagents.rootOf = () => { throw Error('released') }
  const agent = { session: { id: 'child', header: { origin: 'subagent', parentSession: 's' },
    snapshotEvents() { throw Error('unavailable') } } }
  h.add('tool/call', { callId: 'c', arguments: 'example' })
  h.add('tool/call', { callId: 'other', arguments: 'wrong' })
  const pending = h.listeners.get('approval/request')({ agent, callId: 'c', toolName: 'read' }, async () => 'rejected')
  const [detail] = (await api.status(id)).pendingDetails
  assert.equal(detail.toolArgumentsPreview, 'example')
  await api.respond({ ...id, interactionId: detail.interactionId, handoffToDesktop: true })
  assert.equal(await pending, 'rejected')
  assert.deepEqual((await api.status(id)).pendingDetails, [])
})

test('读取历史结果期间到达的交互优先于已稳定的旧结果', async () => {
  const h = titleHost(), api = operations(h.ctx, { grace: 0 })
  await api.dispatch(task)
  h.finish()
  const events = h.ctx.sessionController.events
  let pending
  h.ctx.sessionController.events = () => {
    pending = h.listeners.get('approval/request')({ agent: h.agent, toolName: 'bash' }, assert.fail)
    return events()
  }
  assert.equal((await api.wait(id)).status, 'input-required')
  api.dispose()
  assert.equal(await pending, 'cancelled')
})

const tick = ms => new Promise(resolve => setTimeout(resolve, ms))
const failureOf = code => ({ message: 'rate limited', code, status: 429 })

test('未领取的交互到期自动转交，autoHandoff 为 false 时保持等待', async t => {
  const h = titleHost(), api = operations(h.ctx, { handoffMs: 30, poll: 5000 })
  t.after(() => api.dispose())
  assert.equal((await api.dispatch(task)).autoHandoff, true)
  const request = h.listeners.get('approval/request')
  let calls = 0
  const first = request({ agent: h.agent, toolName: 'bash', callId: 'a' }, () => ++calls)
  assert.equal((await api.status(id)).pendingDetails.length, 1)
  assert.equal(await first, 1)
  assert.equal((await api.status(id)).pendingDetails.length, 0)
  assert.equal((await api.resume({ ...id, prompt: '继续', autoHandoff: false })).autoHandoff, false)
  const second = request({ agent: h.agent, toolName: 'bash', callId: 'b' }, () => ++calls)
  await tick(60)
  assert.equal((await api.status(id)).pendingDetails.length, 1)
  assert.equal(calls, 1)
  await api.respond({ ...id, interactionId: (await api.status(id)).pendingDetails[0].interactionId, decision: 'reject' })
  assert.equal(await second, 'rejected')
})

test('status、result、sessions 与内部 status 均不标记已接收，仅 wait 领取才停止自动转交', async t => {
  const h = titleHost(), api = operations(h.ctx, { handoffMs: 40, poll: 5000 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.items.push({ sessionId: 's', cwd: process.cwd(), running: true, updatedAt: 1 })
  const request = h.listeners.get('approval/request')
  const first = request({ agent: h.agent, toolName: 'bash', callId: 'a' }, () => 'handed-off')
  assert.equal((await api.status(id)).pendingDetails.length, 1)
  assert.equal((await api.result(id)).pendingDetails.length, 1)
  assert.equal((await api.sessions()).sessions.length, 1)
  assert.equal(await first, 'handed-off')
  // resume 内部的 status() 同样只读，不会领取。
  await api.resume({ ...id, prompt: '继续' })
  const second = request({ agent: h.agent, toolName: 'bash', callId: 'b' }, () => 'handed-off')
  const claimed = await api.wait(id)
  assert.equal(claimed.status, 'input-required')
  await tick(80)
  const rest = await api.status(id)
  assert.equal(rest.pendingDetails.length, 1)
  assert.equal(rest.pendingDetails[0].callId, 'b')
  await api.respond({ ...id, interactionId: claimed.pendingDetails[0].interactionId, decision: 'reject' })
  assert.equal(await second, 'rejected')
})

test('同一会话审批 A 被 wait 领取后，审批 B 仍独立计时并超时转交', async t => {
  const h = titleHost(), api = operations(h.ctx, { handoffMs: 40, poll: 5000 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  const request = h.listeners.get('approval/request')
  const a = request({ agent: h.agent, toolName: 'bash', callId: 'a' }, () => 'a-handed-off')
  const claimed = await api.wait(id)
  assert.equal(claimed.pendingDetails[0].callId, 'a')
  await tick(25)
  const b = request({ agent: h.agent, toolName: 'bash', callId: 'b' }, () => 'b-handed-off')
  assert.equal(await b, 'b-handed-off')
  const rest = await api.status(id)
  assert.equal(rest.pendingDetails.length, 1)
  assert.equal(rest.pendingDetails[0].callId, 'a')
  await api.respond({ ...id, interactionId: claimed.pendingDetails[0].interactionId, decision: 'reject' })
  assert.equal(await a, 'rejected')
})

test('重复开启 autoHandoff 不产生重复定时器，并按原 createdAt 计算剩余时间', async t => {
  const h = titleHost(), api = operations(h.ctx, { handoffMs: 40, poll: 5000 })
  t.after(() => api.dispose())
  await api.dispatch({ ...task, autoHandoff: false })
  const request = h.listeners.get('approval/request')
  let calls = 0
  const first = request({ agent: h.agent, toolName: 'bash', callId: 'a' }, () => ++calls)
  await tick(20)
  for (let i = 0; i < 3; i++) assert.equal((await api.configure({ ...id, autoHandoff: true })).autoHandoff, true)
  assert.equal(await first, 1)
  await tick(60)
  assert.equal(calls, 1)
  assert.equal((await api.status(id)).pendingDetails.length, 0)
  // 关闭期间已超过 handoffMs，再开启时按原 createdAt 剩余为 0 立即到期。
  await api.resume({ ...id, prompt: '继续', autoHandoff: false })
  const second = request({ agent: h.agent, toolName: 'bash', callId: 'b' }, () => ++calls)
  await tick(60)
  assert.equal((await api.status(id)).pendingDetails.length, 1)
  await api.configure({ ...id, autoHandoff: true })
  assert.equal(await second, 2)
  assert.equal(calls, 2)
})

test('同一重试链的错误不重复打断 wait，实质变化后可再次返回', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5, grace: 20 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.state.running = true
  const failure = failureOf('RATE_LIMIT')
  h.fire('llm/retry', { retryId: 'r1', retry: 1, maxRetries: 5, delayMs: 1000, provider: 'zai', failure })
  h.fire('llm/retry-started', { retryId: 'r1', retry: 1 })
  const first = await api.wait(id)
  assert.equal(first.status, 'running')
  assert.deepEqual(first.runtimeErrors, [{
    sessionId: 's', rootSessionId: 's', isSubagent: false, retrying: true, error: failure,
    retryId: 'r1', retry: 1, maxRetries: 5, delayMs: 1000, provider: 'zai',
  }])
  assert.equal((await api.wait({ ...id, timeoutMs: 30 })).status, 'timeout')
  h.fire('llm/retry', { retryId: 'r1', retry: 2, maxRetries: 5, delayMs: 2000, provider: 'zai', failure })
  assert.equal((await api.wait({ ...id, timeoutMs: 30 })).status, 'timeout')
  const snapshot = await api.status(id)
  assert.equal(snapshot.runtimeErrors[0].retry, 2)
  assert.equal(snapshot.runtimeErrors[0].delayMs, 2000)
  h.fire('llm/retry', {
    retryId: 'r1', retry: 3, maxRetries: 5, delayMs: 2000, provider: 'zai', failure: failureOf('QUOTA'),
  })
  const changed = await api.wait(id)
  assert.equal(changed.status, 'running')
  assert.equal(changed.runtimeErrors.length, 1)
  assert.equal(changed.runtimeErrors[0].error.code, 'QUOTA')
  assert.equal(changed.runtimeErrors[0].retry, 3)
})

test('wait 返回新运行期错误时保留完整活动错误列表，与 status 一致', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5, grace: 20 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.state.running = true
  const child = h.childAgent('child')
  h.ctx.subagents.rootOf = agent => (agent === child ? { id: 's' } : undefined)
  // 错误 A：根重试，已由第一次 wait 报告。
  h.fire('llm/retry', { retryId: 'r1', retry: 1, delayMs: 10, provider: 'zai', failure: failureOf('RATE_LIMIT') })
  assert.deepEqual((await api.wait(id)).runtimeErrors.map(e => e.sessionId), ['s'])
  // 错误 B：子代理终态失败；wait 返回 [A, B] 而不是仅增量。
  const quota = { message: 'child quota', code: 'QUOTA', status: 429 }
  h.fire('turn/end', { turn: 1, reason: { kind: 'error', error: quota } }, child.session)
  const woken = await api.wait(id)
  assert.deepEqual(woken.runtimeErrors.map(e => [e.sessionId, e.error.code]), [['s', 'RATE_LIMIT'], ['child', 'QUOTA']])
  assert.deepEqual((await api.status(id)).runtimeErrors, woken.runtimeErrors)
  assert.equal((await api.wait({ ...id, timeoutMs: 20 })).status, 'timeout')
})

test('任意 turn/end 清除重试记录，不与终态 failed 并存', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.fire('llm/retry', { retryId: 'r1', retry: 1, delayMs: 100, failure: failureOf('RATE_LIMIT') })
  assert.equal((await api.status(id)).runtimeErrors.length, 1)
  const end = (turn, reason) => {
    h.add('turn/end', { turn, reason })
    h.fire('turn/end', { turn, reason })
  }
  h.add('turn/start', { turn: 1 })
  h.add('assistant/message', { turn: 1, message: { content: [{ type: 'text', text: '结果' }] } })
  end(1, { kind: 'completed' })
  const done = await api.result(id)
  assert.equal(done.status, 'completed')
  assert.equal(done.runtimeErrors, undefined)
  h.add('turn/start', { turn: 2 })
  h.fire('llm/retry', { retryId: 'r2', retry: 1, delayMs: 100, failure: failureOf('TIMEOUT') })
  end(2, { kind: 'aborted', reason: 'user' })
  const failed = await api.result(id)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.reason, 'aborted')
  assert.equal(failed.error, undefined)
  assert.equal(failed.runtimeErrors, undefined)
})

test('子代理终态失败在其释放与根新回合开始后仍可见，新任务提交后清理', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5, grace: 20 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  const child = h.childAgent('child')
  h.ctx.subagents.rootOf = agent => (agent === child ? { id: 's' } : undefined)
  h.children.push({ kind: 'child', id: 'child', activity: 'running' })
  const failure = { message: 'quota', code: 'ACCOUNT_QUOTA', status: 429, requestId: 'req-1', offloadImages: 2 }
  h.fire('llm/retry', { retryId: 'c1', retry: 1, delayMs: 10, provider: 'zai', failure }, child.session)
  h.fire('turn/end', { turn: 1, reason: { kind: 'error', error: failure } }, child.session)
  h.release(child.session)
  h.children[0].activity = 'inactive'
  h.add('turn/start', { turn: 2 })
  h.fire('turn/start', { turn: 2 })
  const woken = await api.wait(id)
  assert.equal(woken.status, 'unknown')
  assert.deepEqual(woken.runtimeErrors, [{
    sessionId: 'child', rootSessionId: 's', isSubagent: true, retrying: false, error: failure,
  }])
  assert.equal((await api.status(id)).runtimeErrors.length, 1)
  h.fire('step/start', { turn: 2 })
  assert.equal((await api.status(id)).runtimeErrors.length, 1)
  await api.resume({ ...id, prompt: '继续' })
  assert.equal((await api.status(id)).runtimeErrors, undefined)
})

test('根回合失败后，排队或外部续发的新根回合成功即清理旧根失败', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5, grace: 20 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  const failure = failureOf('PROVIDER_ERROR')
  // 回合在 WhalePort 之外启动，不经过 send() 的 clearRoot。
  const turn = (n, type, data) => {
    h.add(type, { turn: n, ...data })
    h.fire(type, { turn: n, ...data })
  }
  turn(1, 'turn/start', {})
  turn(1, 'turn/end', { reason: { kind: 'error', error: failure } })
  assert.equal((await api.result(id)).status, 'failed')
  turn(2, 'turn/start', {})
  turn(2, 'assistant/message', { message: { content: [{ type: 'text', text: '恢复' }] } })
  turn(2, 'turn/end', { reason: { kind: 'completed' } })
  for (const read of [api.status, api.wait, api.result]) {
    const snapshot = await read(id)
    assert.equal(snapshot.status, 'completed')
    assert.equal(snapshot.reply, '恢复')
    assert.equal(snapshot.error, undefined)
    assert.equal(snapshot.runtimeErrors, undefined)
  }
  // 错过 turn/start 时，非错误 turn/end 同样清理旧根失败。
  h.add('turn/start', { turn: 3 })
  turn(3, 'turn/end', { reason: { kind: 'error', error: failure } })
  assert.equal((await api.result(id)).status, 'failed')
  h.add('turn/start', { turn: 4 })
  turn(4, 'turn/end', { reason: { kind: 'completed' } })
  assert.equal((await api.result(id)).runtimeErrors, undefined)
})

test('根回合失败但子代理仍活动时经 runtimeErrors 可见，整体终态后由 error 返回且不重复', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5, grace: 20 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  const failure = { message: 'server error', code: 'PROVIDER_ERROR', status: 500, providerRetryAfterMs: 3000, requestId: 'req-9' }
  h.add('turn/start', { turn: 1 })
  h.add('turn/end', { turn: 1, reason: { kind: 'error', error: failure } })
  h.fire('turn/end', { turn: 1, reason: { kind: 'error', error: failure } })
  h.children.push({ kind: 'child', id: 'child', activity: 'running' })
  const running = await api.status(id)
  assert.equal(running.status, 'running')
  assert.deepEqual(running.runtimeErrors, [{
    sessionId: 's', rootSessionId: 's', isSubagent: false, retrying: false, error: failure,
  }])
  const woken = await api.wait(id)
  assert.equal(woken.status, 'running')
  assert.equal(woken.runtimeErrors.length, 1)
  assert.equal((await api.wait({ ...id, timeoutMs: 30 })).status, 'timeout')
  h.children[0].activity = 'inactive'
  const final = await api.result(id)
  assert.equal(final.status, 'failed')
  assert.equal(final.reason, 'error')
  assert.deepEqual(final.error, failure)
  assert.equal(final.runtimeErrors, undefined)
})

test('错误透传仅保留 6 个白名单字段，过滤未知字段与错误类型', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  const failure = {
    message: 'offload', code: 'IMAGE_OFFLOAD_REQUIRED', status: 400, providerRetryAfterMs: 0,
    requestId: 'req', offloadImages: 3, category: 'quota', retryable: true,
  }
  h.add('turn/start', { turn: 1 })
  h.add('turn/end', { turn: 1, reason: { kind: 'error', error: { ...failure, message: 1, code: 2, status: '500', extra: true } } })
  assert.deepEqual((await api.result(id)).error, { providerRetryAfterMs: 0, requestId: 'req', offloadImages: 3 })
  h.events.pop()
  h.add('turn/end', { turn: 1, reason: { kind: 'error', error: failure } })
  assert.deepEqual((await api.result(id)).error, {
    message: 'offload', code: 'IMAGE_OFFLOAD_REQUIRED', status: 400, providerRetryAfterMs: 0, requestId: 'req', offloadImages: 3,
  })
  for (const error of ['plain', null, 42, { code: 1, status: 'x' }]) {
    h.events.pop()
    h.add('turn/end', { turn: 1, reason: { kind: 'error', error } })
    assert.equal((await api.result(id)).error, undefined)
    assert.equal((await api.result(id)).status, 'failed')
  }
  const child = h.childAgent('child')
  h.fire('llm/retry', {
    retryId: 'c', retry: 1, delayMs: 5, provider: 'zai', policyKey: 'k', failure: { ...failure, extra: 1 },
  }, child.session)
  const [runtime] = (await api.status(id)).runtimeErrors
  assert.deepEqual(runtime.error, {
    message: 'offload', code: 'IMAGE_OFFLOAD_REQUIRED', status: 400, providerRetryAfterMs: 0, requestId: 'req', offloadImages: 3,
  })
  assert.equal(runtime.provider, 'zai')
  assert.equal('policyKey' in runtime, false)
  assert.equal('category' in runtime.error, false)
})

test('同一子代理首回合终态失败后，后续回合 completed 即清除旧失败，其他终态与根新回合仍保留', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5, grace: 20 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  const child = h.childAgent('child')
  h.ctx.subagents.rootOf = agent => (agent === child ? { id: 's' } : undefined)
  const failure = { message: 'quota', code: 'ACCOUNT_QUOTA', status: 429 }
  // 第 1 回合：子代理终态失败进入 runtimeErrors。
  h.fire('turn/end', { turn: 1, reason: { kind: 'error', error: failure } }, child.session)
  assert.equal((await api.status(id)).runtimeErrors?.length, 1)
  // 非 completed 的其他终态不算成功，不清除旧失败。
  h.fire('turn/end', { turn: 1, reason: { kind: 'aborted', reason: 'user' } }, child.session)
  assert.equal((await api.status(id)).runtimeErrors?.length, 1)
  // 根会话开始新回合时，子代理终态失败仍保留。
  h.add('turn/start', { turn: 2 })
  h.fire('turn/start', { turn: 2 })
  assert.equal((await api.status(id)).runtimeErrors?.length, 1)
  // 第 2 回合：同一子代理明确成功完成，旧失败被清除，根不再因旧错误返回退出码 2。
  h.fire('turn/end', { turn: 2, reason: { kind: 'completed' } }, child.session)
  assert.equal((await api.status(id)).runtimeErrors, undefined)
})

test('同一重试链后续重试同步最新 requestId、providerRetryAfterMs 与 provider，且不重复打断 wait', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5, grace: 20 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.state.running = true
  const first = { message: 'rate limited', code: 'RATE_LIMIT', status: 429, requestId: 'req-1', providerRetryAfterMs: 1000 }
  h.fire('llm/retry', { retryId: 'r1', retry: 1, maxRetries: 5, delayMs: 1000, provider: 'zai', failure: first })
  const woken = await api.wait(id)
  assert.equal(woken.runtimeErrors[0].error.requestId, 'req-1')
  assert.equal(woken.runtimeErrors[0].error.providerRetryAfterMs, 1000)
  // 同链第 2 次重试：code/status/message 未变，但 requestId、providerRetryAfterMs 与 provider 已更新。
  const second = { ...first, requestId: 'req-2', providerRetryAfterMs: 2500 }
  h.fire('llm/retry', { retryId: 'r1', retry: 2, maxRetries: 5, delayMs: 2500, provider: 'zai-fallback', failure: second })
  // 已报告过的同链重试不再次打断 wait。
  assert.equal((await api.wait({ ...id, timeoutMs: 30 })).status, 'timeout')
  const snapshot = await api.status(id)
  assert.deepEqual(snapshot.runtimeErrors, [{
    sessionId: 's', rootSessionId: 's', isSubagent: false, retrying: true, error: second,
    retryId: 'r1', retry: 2, maxRetries: 5, delayMs: 2500, provider: 'zai-fallback',
  }])
})

test('prompt 回执返回前到达的新错误不被 clearRoot 误清，发送前已存在的旧错误随提交清除', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5, grace: 20 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.finish()
  // 发送前同时存在根会话旧重试错误与子代理旧终态错误，都属于上一任务，应随本次提交清除。
  const child = { id: 'c', header: { origin: 'subagent', parentSession: 's' } }
  h.fire('llm/retry', { retryId: 'old', retry: 1, delayMs: 10, provider: 'zai', failure: failureOf('RATE_LIMIT') })
  h.fire('turn/end', { turn: 1, reason: { kind: 'error', error: failureOf('QUOTA') } }, child)
  assert.equal((await api.status(id)).runtimeErrors.length, 2)
  // 宿主在回执返回前已接受新任务并产生新的 llm/retry；新错保留，子代理旧终态错误仍被精准清除。
  const fresh = { message: 'new task', code: 'QUOTA', status: 429, requestId: 'req-new' }
  const originalPrompt = h.ctx.sessionController.prompt
  h.ctx.sessionController.prompt = async (r) => {
    h.fire('llm/retry', { retryId: 'new', retry: 1, delayMs: 10, provider: 'zai', failure: fresh })
    return originalPrompt(r)
  }
  await api.resume({ ...id, prompt: '继续' })
  h.ctx.sessionController.prompt = originalPrompt
  assert.deepEqual((await api.status(id)).runtimeErrors.map(e => [e.sessionId, e.retryId, e.error.requestId]), [['s', 'new', 'req-new']])
  // 对照：同一会话只保留最新一条；没有新错误到达时，提交前的旧错误随提交清除。
  h.fire('llm/retry', { retryId: 'old2', retry: 1, delayMs: 10, provider: 'zai', failure: failureOf('TIMEOUT') })
  assert.equal((await api.status(id)).runtimeErrors[0].retryId, 'old2')
  await api.resume({ ...id, prompt: '再继续' })
  assert.equal((await api.status(id)).runtimeErrors, undefined)
})

test('sessions 解构 items，排除子代理、旁支与归档，按 cwd、query、limit 过滤且不激活冷会话', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  const cwd = process.cwd()
  h.items.push(
    { sessionId: 's', cwd, running: false, updatedAt: 3, origin: 'user', projections: { values: { title: '[WPort] 审查任务' } } },
    { sessionId: 'cold', cwd, running: false, updatedAt: 2, projections: { values: { title: '旧任务' } } },
    { sessionId: 'sub', cwd, running: true, updatedAt: 9, origin: 'subagent', parentSessionId: 's' },
    { sessionId: 'side', cwd, running: false, updatedAt: 8, origin: 'side' },
    { sessionId: 'archived', cwd, running: false, updatedAt: 7, projections: { values: { title: '归档' } } },
    { sessionId: 'other', cwd: '/', running: true, updatedAt: 6, projections: { values: { title: '别处 Task' } } },
  )
  h.ctx.workspaceRegistry.archivedSessionIds.push('archived')
  let resolved = 0
  h.ctx.sessionController.resolveAgent = () => { resolved++; return { agent: h.agent } }
  const all = await api.sessions()
  assert.deepEqual(all.sessions, [
    {
      sessionId: 's', title: '[WPort] 审查任务', cwd, workspaceId: 'w', running: false, updatedAt: 3,
      interactionMode: 'whaleport', autoHandoff: true, permission: 'read-only',
    },
    { sessionId: 'cold', title: '旧任务', cwd, running: false, updatedAt: 2 },
    { sessionId: 'other', title: '别处 Task', cwd: '/', running: true, updatedAt: 6 },
  ])
  assert.equal(resolved, 0)
  const ids = async query => (await api.sessions(query)).sessions.map(s => s.sessionId)
  assert.deepEqual(await ids({ cwd }), ['s', 'cold'])
  assert.deepEqual(await ids({ workspaceId: 'w' }), ['s'])
  assert.deepEqual(await ids({ cwd: '/' }), ['other'])
  assert.deepEqual(await ids({ cwd: '/nowhere' }), [])
  assert.deepEqual(await ids({ query: 'wport' }), ['s'])
  assert.deepEqual(await ids({ query: 'TASK' }), ['other'])
  assert.deepEqual(await ids({ query: '不存在' }), [])
  assert.deepEqual(await ids({ limit: 2 }), ['s', 'cold'])
  assert.deepEqual(await ids({ limit: 1, cwd }), ['s'])
  assert.equal((await api.sessions({ limit: 100 })).sessions.length, 3)
  for (const limit of [0, 101, 1.5])
    await assert.rejects(api.sessions({ limit }), /limit/)
})

test('sessions 传入不存在的 cwd 时不匹配 cwd 缺失或已删除目录的会话', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  h.items.push(
    { sessionId: 'nocwd', running: false, updatedAt: 2 },
    { sessionId: 'gone', cwd: '/path/that/does/not/exist', running: false, updatedAt: 1 },
  )
  assert.deepEqual((await api.sessions()).sessions.map(s => s.sessionId), ['nocwd', 'gone'])
  assert.deepEqual((await api.sessions({ cwd: '/path/that/does/not/exist' })).sessions, [])
})

test('stop 区分运行、等待输入、空闲、已卸载、不存在与子会话，并默认级联中断活跃子代理', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.state.running = true
  let stopped = await api.stop(id)
  assert.equal(stopped.accepted, true)
  assert.equal(stopped.alreadyIdle, undefined)
  assert.equal(stopped.stopped, undefined)
  assert.equal(stopped.stoppedChildren, undefined)
  assert.equal(stopped.status, 'running')
  assert.deepEqual(h.cancels, [{ sessionId: 's' }])
  assert.deepEqual(h.interrupts, [])
  h.state.running = false
  h.state.pendingInput = ['approval']
  stopped = await api.stop(id)
  assert.equal(stopped.accepted, true)
  assert.equal(stopped.status, 'input-required')
  assert.equal(h.cancels.length, 2)
  h.state.pendingInput = []
  h.finish()
  stopped = await api.stop(id)
  assert.equal(stopped.accepted, false)
  assert.equal(stopped.alreadyIdle, true)
  assert.equal(stopped.stoppedChildren, undefined)
  assert.equal(stopped.status, 'completed')
  assert.equal(stopped.reply, '结果')
  // 根空闲但有活跃子代理时，只中断子代理，不调用根 cancel，返回 accepted: true 与 stoppedChildren。
  h.children.push({ kind: 'child', id: 'child', activity: 'running' })
  stopped = await api.stop(id)
  assert.equal(stopped.accepted, true)
  assert.equal(stopped.alreadyIdle, undefined)
  assert.deepEqual(stopped.stoppedChildren, ['child'])
  assert.equal(stopped.status, 'running')
  assert.deepEqual(stopped.activeChildren, ['child'])
  assert.equal(h.cancels.length, 2)
  assert.deepEqual(h.interrupts, [{ id: 'child', authority: { kind: 'user' } }])
  // 根和活跃子代理同时运行时，两者均被取消/中断。
  h.state.running = true
  stopped = await api.stop(id)
  assert.equal(stopped.accepted, true)
  assert.deepEqual(stopped.stoppedChildren, ['child'])
  assert.equal(h.cancels.length, 3)
  assert.equal(h.interrupts.length, 2)
  h.state.running = false
  h.children.length = 0
  h.agents.delete('s')
  stopped = await api.stop(id)
  assert.equal(stopped.accepted, false)
  assert.equal(stopped.alreadyIdle, true)
  assert.equal(stopped.stoppedChildren, undefined)
  assert.equal(stopped.status, 'completed')
  assert.equal(stopped.permission, undefined)
  assert.equal(h.cancels.length, 3)
  await assert.rejects(api.stop({ sessionId: 'missing' }), /not found/)
  h.agent.session.header.origin = 'subagent'
  await assert.rejects(api.stop(id), /top-level/)
})

test('仅 WhalePort 门控存在挂起交互且宿主空闲时 stop 分别取消根或中断子代理', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.finish()
  const request = h.listeners.get('approval/request')
  const child = h.childAgent('child')
  h.ctx.subagents.rootOf = agent => (agent === child ? { id: 's' } : undefined)
  const childPending = request({ agent: child, toolName: 'bash', callId: 'c' }, () => 'next')
  let stopped = await api.stop(id)
  assert.equal(stopped.accepted, true)
  assert.equal(stopped.alreadyIdle, undefined)
  assert.deepEqual(stopped.stoppedChildren, ['child'])
  assert.equal(h.cancels.length, 0)
  assert.deepEqual(h.interrupts, [{ id: 'child', authority: { kind: 'user' } }])
  await api.respond({ ...id, interactionId: stopped.pendingDetails[0].interactionId, decision: 'reject' })
  assert.equal(await childPending, 'rejected')
  const rootPending = request({ agent: h.agent, toolName: 'bash', callId: 'r' }, () => 'next')
  stopped = await api.stop(id)
  assert.equal(stopped.accepted, true)
  assert.equal(stopped.stoppedChildren, undefined)
  assert.deepEqual(h.cancels, [{ sessionId: 's' }])
  assert.equal(stopped.status, 'input-required')
  await api.respond({ ...id, interactionId: stopped.pendingDetails[0].interactionId, decision: 'reject' })
  assert.equal(await rootPending, 'rejected')
})

test('stop 单个子代理中断失败不阻断兄弟子代理，支持无 interrupt 宿主降级与 external 槽位 best-effort 中断', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.finish()
  // c1 抛错不影响 c2 被中断，且只有成功的 c2 进入 stoppedChildren。
  h.children.push(
    { kind: 'child', id: 'c1', activity: 'running' },
    { kind: 'child', id: 'c2', activity: 'running' },
    { kind: 'child', id: 'ext1', mode: 'external', activity: 'inactive' },
  )
  h.ctx.subagents.capacityOf = () => ({ running: 1 })
  const calls = []
  h.ctx.subagents.interrupt = (targetId, authority) => {
    calls.push({ id: targetId, authority })
    if (targetId === 'c1') throw Error('child gone')
  }
  let stopped = await api.stop(id)
  assert.equal(stopped.accepted, true)
  assert.deepEqual(stopped.stoppedChildren, ['c2'])
  assert.deepEqual(calls, [
    { id: 'c1', authority: { kind: 'user' } },
    { id: 'c2', authority: { kind: 'user' } },
    { id: 'ext1', authority: { kind: 'user' } },
  ])
  // 宿主未暴露 interrupt 时：活跃子代理不误报 alreadyIdle。
  h.ctx.subagents.interrupt = undefined
  h.ctx.subagents.capacityOf = () => ({ running: 0 })
  stopped = await api.stop(id)
  assert.equal(stopped.accepted, false)
  assert.equal(stopped.alreadyIdle, undefined)
  assert.equal(stopped.stoppedChildren, undefined)
  // 根空闲、仅 external 子代理且槽位有占用时：accepted: true，不计入 stoppedChildren 且不误报 alreadyIdle。
  h.children.length = 0
  h.children.push({ kind: 'child', id: 'ext-only', mode: 'external', activity: 'inactive' })
  h.ctx.subagents.capacityOf = () => ({ running: 1 })
  // 老宿主无 interrupt 且仅 external 占槽时，同样不误报 alreadyIdle。
  stopped = await api.stop(id)
  assert.equal(stopped.accepted, false)
  assert.equal(stopped.alreadyIdle, undefined)
  assert.equal(stopped.stoppedChildren, undefined)
  const extCalls = []
  h.ctx.subagents.interrupt = (targetId, authority) => { extCalls.push({ id: targetId, authority }) }
  stopped = await api.stop(id)
  assert.equal(stopped.accepted, true)
  assert.equal(stopped.alreadyIdle, undefined)
  assert.equal(stopped.stoppedChildren, undefined)
  assert.deepEqual(extCalls, [{ id: 'ext-only', authority: { kind: 'user' } }])
  // 桌面挂起项触发子代理级联中断。
  h.children.length = 0
  h.children.push({ kind: 'child', id: 'desk-child', mode: 'continuable', activity: 'inactive' })
  h.ctx.subagents.capacityOf = () => ({ running: 0 })
  h.pending.push({ agentId: 'desk-child', event: 'approval/request' })
  extCalls.length = 0
  stopped = await api.stop(id)
  assert.equal(stopped.accepted, true)
  assert.deepEqual(stopped.stoppedChildren, ['desk-child'])
  assert.deepEqual(extCalls, [{ id: 'desk-child', authority: { kind: 'user' } }])
  h.pending.length = 0
  h.children.length = 0
  // 全部空闲且无挂起项时才返回 alreadyIdle。
  stopped = await api.stop(id)
  assert.equal(stopped.accepted, false)
  assert.equal(stopped.alreadyIdle, true)
  assert.equal(stopped.stoppedChildren, undefined)
})

test('stop 传 agentId 仅中断指定子代理，不影响主会话与兄弟子代理并校验目标边界', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.state.running = true
  h.children.push(
    { kind: 'child', id: 'c1', mode: 'continuable', activity: 'running' },
    { kind: 'child', id: 'c2', mode: 'continuable', activity: 'running' },
    { kind: 'child', id: 'idle-child', mode: 'continuable', activity: 'inactive' },
    { kind: 'child', id: 'ext1', mode: 'external', activity: 'inactive' },
  )
  // 仅中断 c1，不取消根回合、不动 c2。
  let stopped = await api.stop({ ...id, agentId: 'c1' })
  assert.equal(stopped.accepted, true)
  assert.equal(stopped.alreadyIdle, undefined)
  assert.deepEqual(stopped.stoppedChildren, ['c1'])
  assert.deepEqual(h.cancels, [])
  assert.deepEqual(h.interrupts, [{ id: 'c1', authority: { kind: 'user' } }])
  // 空闲子代理返回 alreadyIdle。
  stopped = await api.stop({ ...id, agentId: 'idle-child' })
  assert.equal(stopped.accepted, false)
  assert.equal(stopped.alreadyIdle, true)
  assert.equal(stopped.stoppedChildren, undefined)
  assert.equal(h.interrupts.length, 1)
  // 外部子代理依据槽位占用判定是否活跃。
  stopped = await api.stop({ ...id, agentId: 'ext1' })
  assert.equal(stopped.accepted, false)
  assert.equal(stopped.alreadyIdle, true)
  h.ctx.subagents.capacityOf = () => ({ running: 1 })
  stopped = await api.stop({ ...id, agentId: 'ext1' })
  assert.equal(stopped.accepted, true)
  assert.deepEqual(stopped.stoppedChildren, ['ext1'])
  assert.deepEqual(h.interrupts.at(-1), { id: 'ext1', authority: { kind: 'user' } })
  // 桌面挂起项对单目标子代理同样视为活跃。
  h.children.length = 0
  h.children.push(
    { kind: 'child', id: 'c1', mode: 'continuable', activity: 'inactive' },
    { kind: 'child', id: 'c2', mode: 'continuable', activity: 'running' },
  )
  h.pending.push({ agentId: 'c1', event: 'approval/request' })
  h.ctx.subagents.interrupt = (targetId, authority) => { h.interrupts.push({ id: targetId, authority }) }
  stopped = await api.stop({ ...id, agentId: 'c1' })
  assert.equal(stopped.accepted, true)
  assert.deepEqual(stopped.stoppedChildren, ['c1'])
  h.pending.length = 0
  // 不存在、根自身与 unreadable 均拒绝。
  await assert.rejects(api.stop({ ...id, agentId: 'nope' }), /Subagent not found/)
  await assert.rejects(api.stop({ ...id, agentId: 's' }), /Subagent not found/)
  h.children.push({ kind: 'diagnostic', id: 'bad' })
  await assert.rejects(api.stop({ ...id, agentId: 'bad' }), /unreadable/)
  // 显式单目标中断抛错时直接向上抛出。
  h.ctx.subagents.interrupt = () => { throw Error('interrupt boom') }
  await assert.rejects(api.stop({ ...id, agentId: 'c2' }), /interrupt boom/)
  // 老宿主无 interrupt 且目标子代理活跃时明确抛错，不误报 alreadyIdle。
  h.ctx.subagents.interrupt = undefined
  await assert.rejects(api.stop({ ...id, agentId: 'c2' }), /Subagent interrupt unavailable/)
})

test('resume 支持 mode: steer 在运行中会话插队纠偏，保留子代理错误并拦截等待输入和重试期', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  // 子代理运行且子代理已产生终态错误时，默认 queue 拒发，steer 可投递且不清空子代理错误。
  const child = h.childAgent('c1')
  h.ctx.subagents.rootOf = agent => (agent === child ? { id: 's' } : undefined)
  h.children.push({ kind: 'child', id: 'c1', mode: 'continuable', activity: 'running' })
  h.fire('turn/end', { turn: 1, reason: { kind: 'error', error: { message: 'child fail', code: 'ERR' } } }, child.session)
  await assert.rejects(api.resume({ ...id, prompt: '默认排队' }), /Session busy/)
  const steered = await api.resume({ ...id, prompt: '纠正方向', mode: 'steer' })
  assert.equal(steered.status, 'accepted')
  assert.equal(steered.mode, 'steer')
  assert.equal(h.prompts.at(-1).mode, 'steer')
  assert.equal((await api.status(id)).runtimeErrors?.length, 1)
  // 根会话自身运行中也可 steer；仅子代理重试期不拦截主会话 steer，只有根自身重试期拦截。
  h.state.running = true
  h.fire('llm/retry', { retryId: 'rc1', retry: 1, maxRetries: 3, delayMs: 1000, provider: 'zai', failure: { message: 'child rate limit', code: 'RATE_LIMIT' } }, child.session)
  const rootSteer = await api.resume({ ...id, prompt: '跳过重试子代理', mode: 'steer' })
  assert.equal(rootSteer.status, 'accepted')
  assert.equal(rootSteer.mode, 'steer')
  h.state.running = false
  // 等待输入与根自身重试期仍拒绝 steer。
  h.state.pendingInput = ['approval']
  await assert.rejects(api.resume({ ...id, prompt: '再纠偏', mode: 'steer' }), /waiting for input/)
  h.state.pendingInput = []
  h.fire('llm/retry', { retryId: 'r1', retry: 1, maxRetries: 3, delayMs: 1000, provider: 'zai', failure: { message: 'rate limit', code: 'RATE_LIMIT' } })
  await assert.rejects(api.resume({ ...id, prompt: '重试纠偏', mode: 'steer' }), /retrying/)
  // 空闲会话也可 steer，并正常清理根自身旧重试错误。
  h.children.length = 0
  h.fire('turn/end', { turn: 1, reason: { kind: 'completed' } })
  h.finish()
  const idleSteer = await api.resume({ ...id, prompt: '继续', mode: 'steer' })
  assert.equal(idleSteer.mode, 'steer')
  assert.equal(h.prompts.at(-1).mode, 'steer')
  assert.equal((await api.status(id)).runtimeErrors, undefined)
  // 默认 resume 仍以 queue 投递且不返回 mode 字段。
  const plain = await api.resume({ ...id, prompt: '普通续用' })
  assert.equal(plain.mode, undefined)
  assert.equal(h.prompts.at(-1).mode, 'queue')
})

test('级联 stop 抑制被中断子代理的 subagent-settled 通知唤醒根会话，用户消息、resume 与单停不抑制', async t => {
  const h = titleHost(), api = operations(h.ctx, { suppressMs: 40 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  const preStep = h.listeners.get('agent/pre-step')
  assert.equal(typeof preStep, 'function')
  h.children.push(
    { kind: 'child', id: 'c1', parentId: 's', mode: 'continuable', activity: 'running' },
    { kind: 'child', id: 'g1', parentId: 'c1', mode: 'continuable', activity: 'running' },
  )
  // 级联 stop 后，被中断子代理 c1 的纯结算通知与孙子代理 g1 发往 c1 的结算通知在 step 1 均被拒绝，不调用 next()。
  await api.stop(id)
  let nextCalls = 0
  const next = () => { nextCalls++; return Promise.resolve({ kind: 'enter', messages: [] }) }
  const settledMsg = { source: { kind: 'subagent-settled', senderSessionId: 'c1' } }
  const grandSettledMsg = { source: { kind: 'subagent-settled', senderSessionId: 'g1' } }
  assert.deepEqual(await preStep({ agent: { id: 's' }, messages: [settledMsg], step: 1 }, next), { kind: 'reject' })
  assert.deepEqual(await preStep({ agent: { id: 'c1' }, messages: [grandSettledMsg], step: 1 }, next), { kind: 'reject' })
  assert.equal(nextCalls, 0)
  // 混合 [settledMsg, userMsg] 或 step > 1 时放行并清除抑制。
  const userMsg = { source: { kind: 'user' } }
  assert.equal((await preStep({ agent: { id: 's' }, messages: [settledMsg, userMsg], step: 1 }, next)).kind, 'enter')
  assert.equal((await preStep({ agent: { id: 's' }, messages: [settledMsg], step: 1 }, next)).kind, 'enter')
  assert.equal((await preStep({ agent: { id: 'c1' }, messages: [grandSettledMsg], step: 2 }, next)).kind, 'enter')
  assert.equal((await preStep({ agent: { id: 'c1' }, messages: [grandSettledMsg], step: 1 }, next)).kind, 'enter')
  assert.equal(nextCalls, 4)
  // interrupt 抛错时剔除该失败子代理，不误抑制其后续结算通知。
  h.children.length = 0
  h.children.push(
    { kind: 'child', id: 'c-fail', parentId: 's', mode: 'continuable', activity: 'running' },
    { kind: 'child', id: 'c-ok', parentId: 's', mode: 'continuable', activity: 'running' },
  )
  h.ctx.subagents.interrupt = (targetId) => { if (targetId === 'c-fail') throw Error('fail') }
  await api.stop(id)
  const failSettled = { source: { kind: 'subagent-settled', senderSessionId: 'c-fail' } }
  const okSettled = { source: { kind: 'subagent-settled', senderSessionId: 'c-ok' } }
  assert.deepEqual(await preStep({ agent: { id: 's' }, messages: [okSettled], step: 1 }, next), { kind: 'reject' })
  assert.equal((await preStep({ agent: { id: 's' }, messages: [failSettled], step: 1 }, next)).kind, 'enter')
  assert.equal(nextCalls, 5)
  // session/disposed 自动清理抑制。
  h.ctx.subagents.interrupt = (targetId, authority) => { h.interrupts.push({ id: targetId, authority }) }
  await api.stop(id)
  h.release({ id: 's', header: {} })
  assert.equal((await preStep({ agent: { id: 's' }, messages: [okSettled], step: 1 }, next)).kind, 'enter')
  // TTL 到期自动清理抑制。
  await api.stop(id)
  await new Promise((r) => setTimeout(r, 60))
  assert.equal((await preStep({ agent: { id: 's' }, messages: [okSettled], step: 1 }, next)).kind, 'enter')
  // 用户主动 resume 后立即清除抑制。
  await api.stop(id)
  h.children.length = 0
  h.finish()
  await api.resume({ ...id, prompt: '继续' })
  assert.equal((await preStep({ agent: { id: 's' }, messages: [okSettled], step: 1 }, next)).kind, 'enter')
  // 单目标 stop --agent 不抑制结算通知，以便主会话收到子代理已停止的通知。
  h.children.push({ kind: 'child', id: 'c1', parentId: 's', mode: 'continuable', activity: 'running' })
  await api.stop({ ...id, agentId: 'c1' })
  assert.equal((await preStep({ agent: { id: 's' }, messages: [settledMsg], step: 1 }, next)).kind, 'enter')
})

test('configure 权限失败短路不切模式不转交，whaleport 转 desktop 批量转交，desktop 转 whaleport 只接管新交互', async t => {
  const h = titleHost(), api = operations(h.ctx, { handoffMs: 5000 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  const request = h.listeners.get('approval/request'), ask = h.listeners.get('user-questions/request')
  let calls = 0
  const next = () => ++calls
  const approval = request({ agent: h.agent, toolName: 'bash', callId: 'a' }, next)
  const question = ask({ agent: h.agent, questions: [{ id: 'q', question: '?' }] }, next)
  assert.equal((await api.status(id)).pendingDetails.length, 2)
  h.ctx.get = key => ({
    permissionPresets: h.presets,
    commands: { execute: async () => ({ result: { kind: 'error', text: 'sandbox veto' } }) },
  })[key]
  await assert.rejects(api.configure({ ...id, permission: 'auto', interactionMode: 'desktop', autoHandoff: false }), /sandbox veto/)
  const untouched = await api.status(id)
  assert.equal(untouched.interactionMode, 'whaleport')
  assert.equal(untouched.autoHandoff, true)
  assert.equal(untouched.pendingDetails.length, 2)
  assert.equal(calls, 0)
  await assert.rejects(api.configure(id), /at least one/)
  await assert.rejects(api.configure({ ...id, permission: 'custom' }), /preset/)
  await assert.rejects(api.configure({ ...id, permission: 'unknown' }), /preset/)
  await assert.rejects(api.configure({ ...id, interactionMode: 'auto' }), /interactionMode/)
  h.agent.session.header.origin = 'side'
  await assert.rejects(api.configure({ ...id, autoHandoff: true }), /top-level/)
  delete h.agent.session.header.origin
  h.ctx.workspaceRegistry.archivedSessionIds.push('s')
  await assert.rejects(api.configure({ ...id, autoHandoff: true }), /archived/)
  h.ctx.workspaceRegistry.archivedSessionIds.length = 0
  const switched = await api.configure({ ...id, interactionMode: 'desktop', autoHandoff: false })
  assert.equal(switched.handedOffCount, 2)
  assert.equal(switched.interactionMode, 'desktop')
  assert.equal(switched.autoHandoff, false)
  assert.equal(switched.permission, 'read-only')
  assert.equal(switched.status, 'unknown')
  assert.deepEqual([await approval, await question], [1, 2])
  assert.equal(calls, 2)
  h.pending.push({ agentId: 's', event: 'approval/request' })
  const back = await api.configure({ ...id, interactionMode: 'whaleport' })
  assert.equal(back.handedOffCount, 0)
  assert.equal(back.interactionMode, 'whaleport')
  assert.equal(back.autoHandoff, false)
  assert.equal(back.status, 'input-required')
  const taken = request({ agent: h.agent, toolName: 'bash', callId: 'c' }, next)
  const after = await api.status(id)
  assert.equal(after.pendingDetails.length, 2)
  const mine = after.pendingDetails.find(d => d.source === 'whaleport')
  assert.equal(mine.callId, 'c')
  await api.respond({ ...id, interactionId: mine.interactionId, decision: 'reject' })
  assert.equal(await taken, 'rejected')
  assert.equal(calls, 2)
  h.ctx.get = key => ({
    permissionPresets: h.presets,
    commands: { execute: async (agent, command) => {
      h.presets.set(agent.session, command.slice('/permission '.length))
      return { result: { kind: 'success' } }
    } },
  })[key]
  const upgraded = await api.configure({ ...id, permission: 'auto' })
  assert.equal(upgraded.permission, 'auto')
  assert.equal(upgraded.handedOffCount, 0)
  assert.equal(upgraded.autoHandoff, false)
  assert.deepEqual(h.changes, ['auto'])
})

test('权限命令返回成功但预设未变时拒绝继续，不切模式、不转交也不发送', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.ctx.get = key => ({
    permissionPresets: h.presets,
    commands: { execute: async () => ({ result: { kind: 'success' } }) },
  })[key]
  await assert.rejects(api.resume({ ...id, prompt: '继续', permission: 'auto' }), /did not take effect/)
  assert.equal(h.prompts.length, 1)
  const request = h.listeners.get('approval/request')
  const pending = request({ agent: h.agent, toolName: 'bash', callId: 'a' }, () => 'next')
  await assert.rejects(api.configure({ ...id, permission: 'auto', interactionMode: 'desktop' }), /did not take effect/)
  const after = await api.status(id)
  assert.equal(after.permission, 'read-only')
  assert.equal(after.interactionMode, 'whaleport')
  assert.equal(after.pendingDetails.length, 1)
  await api.respond({ ...id, interactionId: after.pendingDetails[0].interactionId, decision: 'reject' })
  assert.equal(await pending, 'rejected')
})

test('dispatch 与 resume 回执附带 profile 与 autoHandoff，resume 未传时继承，失败时回滚', async t => {
  const h = titleHost(), api = operations(h.ctx, { handoffMs: 30, poll: 5000 })
  t.after(() => api.dispose())
  const settings = { profile: 'web' }
  const created = await api.dispatch({ ...task, autoHandoff: false }, undefined, settings)
  assert.equal(created.profile, 'web')
  assert.equal(created.autoHandoff, false)
  assert.equal(created.interactionMode, 'whaleport')
  h.finish()
  const inherited = await api.resume({ ...id, prompt: '继续' }, undefined, settings)
  assert.equal(inherited.profile, 'web')
  assert.equal(inherited.autoHandoff, false)
  assert.equal((await api.resume({ ...id, prompt: '继续', autoHandoff: true }, undefined, settings)).autoHandoff, true)
  h.state.running = true
  await assert.rejects(
    api.resume({ ...id, prompt: '继续', interactionMode: 'desktop', autoHandoff: false }, undefined, settings), /busy/)
  h.state.running = false
  const rolled = await api.status(id)
  assert.equal(rolled.interactionMode, 'whaleport')
  // 回滚后 autoHandoff 仍为 true：新交互到期自动转交。
  const request = h.listeners.get('approval/request')
  assert.equal(await request({ agent: h.agent, toolName: 'bash', callId: 'p' }, () => 'handed-off'), 'handed-off')
  const plain = await api.resume({ ...id, prompt: '继续' })
  assert.equal('profile' in plain, false)
  assert.equal(plain.autoHandoff, true)
  await api.resume({ ...id, prompt: '继续', interactionMode: 'desktop' })
  assert.equal((await api.status(id)).interactionMode, 'desktop')
  // desktop 模式不登记交互，autoHandoff 不参与计时。
  assert.equal(await request({ agent: h.agent, toolName: 'bash', callId: 'd' }, () => 'desktop'), 'desktop')
  await assert.rejects(api.resume({ ...id, prompt: '继续', autoHandoff: 'no' }), /autoHandoff/)
  await api.dispose()
  const fresh = operations(h.ctx)
  t.after(() => fresh.dispose())
  const again = await fresh.dispatch(task)
  assert.equal(again.autoHandoff, true)
  assert.equal('profile' in again, false)
})

test('status、result、wait 超时与 sessions 列表项统一返回生效的 autoHandoff', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5, grace: 20 })
  t.after(() => api.dispose())
  await api.dispatch({ ...task, autoHandoff: false })
  h.state.running = true
  h.items.push({ sessionId: 's', cwd: process.cwd(), running: true, updatedAt: 1 })
  assert.equal((await api.status(id)).autoHandoff, false)
  assert.equal((await api.wait({ ...id, timeoutMs: 15 })).autoHandoff, false)
  assert.equal((await api.sessions()).sessions[0].autoHandoff, false)
  await api.configure({ ...id, autoHandoff: true })
  assert.equal((await api.status(id)).autoHandoff, true)
  assert.equal((await api.result(id)).autoHandoff, true)
  assert.equal((await api.sessions()).sessions[0].autoHandoff, true)
  // 停服释放后不再附带 autoHandoff。
  api.releaseInteractions()
  assert.equal('autoHandoff' in (await api.status(id)), false)
  assert.equal('autoHandoff' in (await api.sessions()).sessions[0], false)
})

test('configure 在异步解析或改权限期间停服释放后，不恢复门控拦截也不转交挂起项', async t => {
  const h = titleHost(), api = operations(h.ctx, { handoffMs: 60000 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  const request = h.listeners.get('approval/request')
  const pending = request({ agent: h.agent, toolName: 'bash', callId: 'a' }, () => 'released')
  const original = h.ctx.sessionController.resolveAgent
  h.ctx.sessionController.resolveAgent = async (sessionId) => {
    api.releaseInteractions()
    return original(sessionId)
  }
  const result = await api.configure({ ...id, interactionMode: 'desktop', autoHandoff: false })
  assert.equal(result.handedOffCount, 0)
  assert.equal(result.interactionMode, undefined)
  assert.equal(result.autoHandoff, undefined)
  assert.equal(await pending, 'released')
  // 再次以 whaleport 模式触发，停服后新请求同样不应被重新拦截。
  h.ctx.sessionController.resolveAgent = async (sessionId) => {
    api.releaseInteractions()
    return original(sessionId)
  }
  await api.configure({ ...id, interactionMode: 'whaleport', autoHandoff: true })
  assert.equal(await request({ agent: h.agent, toolName: 'bash', callId: 'b' }, () => 'direct'), 'direct')
})

test('resume 与 configure 共用会话级互斥：持锁期间另一写操作被拒绝，失败回滚不覆盖已生效配置', async t => {
  const h = titleHost(), api = operations(h.ctx, { handoffMs: 5000 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.finish()
  await api.configure({ ...id, interactionMode: 'desktop' })
  // 让 prompt 挂起，模拟 resume 提交进行中。
  const originalPrompt = h.ctx.sessionController.prompt
  let releasePrompt, enteredPrompt
  const promptEntered = new Promise(r => { enteredPrompt = r })
  h.ctx.sessionController.prompt = async (r) => {
    h.prompts.push(r)
    enteredPrompt()
    await new Promise(r2 => { releasePrompt = r2 })
    return { accepted: false }
  }
  const pending = api.resume({ ...id, prompt: '继续', interactionMode: 'whaleport' })
  await promptEntered
  // resume 持锁期间：configure 被互斥拒绝，不交叉写入。
  await assert.rejects(api.configure({ ...id, interactionMode: 'whaleport', autoHandoff: false }), /submission is already in progress/)
  // 只读与控制操作不受互斥影响。
  assert.equal((await api.status(id)).interactionMode, 'whaleport')
  assert.equal((await api.result(id)).status, 'completed')
  assert.equal((await api.stop(id)).alreadyIdle, true)
  assert.equal((await api.wait({ ...id, timeoutMs: 10 })).status, 'timeout')
  // 放行后 resume 失败回滚到提交前的 desktop，被拒绝的 configure 不留下任何写入。
  releasePrompt()
  await assert.rejects(pending, /did not confirm receipt/)
  h.ctx.sessionController.prompt = originalPrompt
  const rolled = await api.status(id)
  assert.equal(rolled.interactionMode, 'desktop')
  assert.equal(rolled.autoHandoff, true)
  // 锁已释放：configure 可正常生效。
  const switched = await api.configure({ ...id, interactionMode: 'whaleport', autoHandoff: false })
  assert.equal(switched.interactionMode, 'whaleport')
  assert.equal(switched.autoHandoff, false)
  // 反向：configure 持锁期间 resume 被拒绝，不会先记录旧值再回滚。
  let releaseConfigure, enteredConfigure
  const configureEntered = new Promise(r => { enteredConfigure = r })
  h.ctx.get = key => ({
    permissionPresets: h.presets,
    commands: { execute: async (agent, command) => {
      enteredConfigure()
      await new Promise(r => { releaseConfigure = r })
      h.presets.set(agent.session, command.slice('/permission '.length))
      return { result: { kind: 'success' } }
    } },
  })[key]
  const configuring = api.configure({ ...id, permission: 'auto' })
  await configureEntered
  await assert.rejects(api.resume({ ...id, prompt: '继续', interactionMode: 'desktop' }), /submission is already in progress/)
  assert.equal(h.prompts.length, 2)
  releaseConfigure()
  assert.equal((await configuring).permission, 'auto')
  const after = await api.status(id)
  assert.equal(after.permission, 'auto')
  assert.equal(after.interactionMode, 'whaleport')
  assert.equal(after.autoHandoff, false)
})

test('wait 中止时不提前标记 runtimeErrors 已通知，且仅标记本次快照实际包含的错误', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5, grace: 20 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.state.running = true
  const failure = { message: 'rate limit', code: 'RATE_LIMIT', status: 429 }
  h.fire('llm/retry', { retryId: 'r1', retry: 1, delayMs: 10, provider: 'zai', failure })
  const stop = new AbortController()
  const originalStatus = h.ctx.sessionController.state
  h.ctx.sessionController.state = async (...args) => {
    const state = await originalStatus(...args)
    stop.abort()
    return state
  }
  await assert.rejects(api.wait({ ...id, timeoutMs: 200 }, stop.signal))
  h.ctx.sessionController.state = originalStatus
  // 因外部已中止未交付，下一次 wait 仍应立即返回该未通知错误。
  const woken = await api.wait({ ...id, timeoutMs: 200 })
  assert.equal(woken.status, 'running')
  assert.equal(woken.runtimeErrors.length, 1)
  assert.equal(woken.runtimeErrors[0].error.message, 'rate limit')
  // 已成功交付并标记后，再次 wait 应正常等待至超时。
  assert.equal((await api.wait({ ...id, timeoutMs: 25 })).status, 'timeout')
})

test('progress 查根返回最新步骤与活跃子代理摘要，保持只读且不取消自动转交', async t => {
  const h = titleHost(), api = operations(h.ctx, { handoffMs: 40, poll: 5000 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.state.running = true
  let request
  const original = h.ctx.sessionController.events
  h.ctx.sessionController.events = (r) => { request = r; return original(r) }
  h.add('turn/start', { turn: 2 })
  // 纯 thinking 消息没有可读文本，不产出空步骤。
  h.add('assistant/message', { turn: 2, message: { content: [{ type: 'thinking', thinking: '...' }] } })
  h.add('tool/call', { turn: 2, callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' })
  h.add('tool/result', { turn: 2, message: { toolCallId: 'c1', content: [{ type: 'text', text: 'ok' }] } })
  // 对应 tool/call 落在窗口外：省略 tool 并保留 callId，错误 reason 并入摘要。
  h.add('tool/result', { turn: 2, message: { source: { kind: 'tool', callId: 'old' }, isError: true, content: [] }, error: { code: 'E_FAIL', reason: 'boom' } })
  h.add('job/registered', { jobId: 'j1', owner: 's', kind: 'workflow', label: 'flow', startedAt: 1 })
  h.add('job/settled', { jobId: 'j1', owner: 's', kind: 'workflow', label: 'flow', status: 'failed', detail: 'killed' })
  h.add('llm/retry', { retryId: 'r1', retry: 2, maxRetries: 5, delayMs: 10, provider: 'zai', failure: { code: 'RATE_LIMIT', message: 'rate limited' } })
  h.add('turn/end', { turn: 2, reason: { kind: 'error', error: { message: 'boom' } } })
  h.children.push(
    { kind: 'child', id: 'run', parentId: 's', path: 'reviewer', label: '核查', mode: 'continuable', activity: 'running' },
    { kind: 'child', id: 'done', parentId: 's', name: 'old', label: '旧', mode: 'continuable', activity: 'inactive' },
    { kind: 'child', id: 'ask', parentId: 's', label: 'ask', mode: 'one-shot', activity: 'inactive' },
  )
  const child = h.childAgent('ask')
  h.ctx.subagents.rootOf = agent => (agent === child ? { id: 's' } : undefined)
  const pending = h.listeners.get('approval/request')({ agent: child, toolName: 'bash', callId: 'c' }, () => 'handed-off')
  const result = await api.progress(id)
  assert.deepEqual(request, { address: { kind: 'session', sessionId: 's' }, maxMessages: 200 })
  assert.equal(result.sessionId, 's')
  assert.equal(result.agentId, 's')
  assert.equal(result.cursor, h.state.cursor)
  assert.equal(result.lastActivityAt, h.events.at(-1).event.time)
  assert.equal(result.truncated, false)
  assert.deepEqual(result.steps.map(s => s.type), ['turn-start', 'tool-call', 'tool-result', 'tool-result', 'job', 'job', 'retry', 'turn-end'])
  assert.deepEqual(result.steps[0], { seq: result.steps[0].seq, time: result.steps[0].time, type: 'turn-start', turn: 2 })
  assert.deepEqual(result.steps[1], { seq: result.steps[1].seq, time: result.steps[1].time, type: 'tool-call', tool: 'read', summary: '{"path":"a.ts"}' })
  assert.deepEqual(result.steps[2], { seq: result.steps[2].seq, time: result.steps[2].time, type: 'tool-result', tool: 'read', isError: false, summary: 'ok' })
  assert.deepEqual(result.steps[3], { seq: result.steps[3].seq, time: result.steps[3].time, type: 'tool-result', callId: 'old', isError: true, summary: 'boom' })
  assert.deepEqual(result.steps[4], { seq: result.steps[4].seq, time: result.steps[4].time, type: 'job', kind: 'workflow', status: 'registered', summary: 'flow' })
  assert.deepEqual(result.steps[5], { seq: result.steps[5].seq, time: result.steps[5].time, type: 'job', kind: 'workflow', status: 'failed', summary: 'killed' })
  assert.deepEqual(result.steps[6], { seq: result.steps[6].seq, time: result.steps[6].time, type: 'retry', retry: 2, errorCode: 'RATE_LIMIT', summary: 'rate limited' })
  assert.deepEqual(result.steps[7], { seq: result.steps[7].seq, time: result.steps[7].time, type: 'turn-end', reason: 'error', summary: 'boom' })
  // 已结束子代理不列出；gate 挂起的子代理为 waiting-input。
  assert.deepEqual(result.activeSubagents, [
    { agentId: 'run', name: 'reviewer', label: '核查', mode: 'continuable', state: 'running' },
    { agentId: 'ask', label: 'ask', mode: 'one-shot', state: 'waiting-input' },
  ])
  // 真正只读：未领取、未等待预览，挂起项仍在且 60 秒自动转交计时未被取消。
  assert.equal((await api.status(id)).pendingDetails.length, 1)
  assert.equal(await pending, 'handed-off')
  // 转交后进入 DSH 界面的挂起项同样按 agentId 匹配为 waiting-input，根自身的挂起不列入。
  h.children[0].activity = 'inactive'
  h.pending.push({ agentId: 'run', event: 'approval/request' }, { agentId: 's', event: 'approval/request' })
  const desktop = await api.progress({ ...id, limit: 1 })
  assert.deepEqual(desktop.activeSubagents, [{ agentId: 'run', name: 'reviewer', label: '核查', mode: 'continuable', state: 'waiting-input' }])
  assert.deepEqual(desktop.steps.map(s => s.type), ['turn-end'])
  assert.equal(desktop.truncated, true)
})

test('progress --agent 钻取单子代理，拒绝非所属、external 与 diagnostic 子代理', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  h.children.push(
    { kind: 'child', id: 'kid', parentId: 's', name: 'worker', label: '干活', mode: 'continuable', activity: 'running' },
    { kind: 'child', id: 'ext', parentId: 's', mode: 'external', activity: 'inactive' },
    { kind: 'diagnostic', id: 'bad', reason: 'corrupt' },
  )
  h.add('turn/start', { turn: 1 }, 'kid')
  h.add('assistant/message', { turn: 1, message: { content: [{ type: 'text', text: '子代理回复' }] } }, 'kid')
  h.add('assistant/message', { turn: 1, message: { content: [{ type: 'tool-call' }] } }, 'kid')
  let request
  const original = h.ctx.sessionController.events
  h.ctx.sessionController.events = (r) => { request = r; return original(r) }
  const drill = await api.progress({ ...id, agentId: 'kid', limit: 5 })
  assert.deepEqual(request, {
    address: { kind: 'subagent', parentSessionId: 's', childSessionId: 'kid', mode: 'continuable' }, maxMessages: 200,
  })
  assert.equal(drill.agentId, 'kid')
  assert.equal('activeSubagents' in drill, false)
  assert.deepEqual(drill.steps.map(s => [s.type, s.text]), [['turn-start', undefined], ['assistant', '子代理回复']])
  assert.equal(drill.truncated, false)
  // agentId 等于根会话时等同查根。
  const root = await api.progress({ ...id, agentId: 's' })
  assert.equal(root.agentId, 's')
  assert.deepEqual(request.address, { kind: 'session', sessionId: 's' })
  assert.deepEqual(root.activeSubagents, [{ agentId: 'kid', name: 'worker', label: '干活', mode: 'continuable', state: 'running' }])
  await assert.rejects(api.progress({ ...id, agentId: 'nope' }), /not found/)
  await assert.rejects(api.progress({ ...id, agentId: 'ext' }), /External/)
  await assert.rejects(api.progress({ ...id, agentId: 'bad' }), /unreadable/)
  for (const limit of [0, 51, 1.5]) await assert.rejects(api.progress({ ...id, limit }), /limit/)
  await assert.rejects(api.progress({ sessionId: 'missing' }), /not found/)
})

test('progress 有限窗口 sinceCursor 与四类 truncated，空窗口省略 lastActivityAt', async t => {
  const h = titleHost(), api = operations(h.ctx)
  t.after(() => api.dispose())
  await api.dispatch(task)
  const empty = await api.progress(id)
  assert.deepEqual(empty, { sessionId: 's', agentId: 's', cursor: 0, steps: [], truncated: false })
  for (let i = 1; i <= 5; i++) h.add('turn/start', { turn: i })
  // 窗口覆盖时只返回游标之后的新增步骤。
  const incremental = await api.progress({ ...id, sinceCursor: 3 })
  assert.deepEqual(incremental.steps.map(s => s.seq), [4, 5])
  assert.equal(incremental.truncated, false)
  assert.equal(incremental.cursor, 5)
  assert.equal(incremental.lastActivityAt, h.events.at(-1).event.time)
  const none = await api.progress({ ...id, sinceCursor: 5 })
  assert.deepEqual(none.steps, [])
  assert.equal(none.truncated, false)
  assert.equal(none.cursor, 5)
  // 窗口起点晚于 sinceCursor + 1 且仍有更早历史：明确告知可能遗漏。
  h.events.length = 0
  for (let i = 1; i <= 3; i++) h.add('turn/start', { turn: i })
  h.state.hasMore = true
  const gap = await api.progress({ ...id, sinceCursor: 1 })
  assert.deepEqual(gap.steps.map(s => s.seq), [6, 7, 8])
  assert.equal(gap.truncated, true)
  // 窗口起点已覆盖到 sinceCursor 时，即使仍有更早历史也不算断档。
  assert.equal((await api.progress({ ...id, sinceCursor: 5 })).truncated, false)
  // 空窗口带 sinceCursor 且仍有更早历史：同样告知可能遗漏，并省略 lastActivityAt。
  h.events.length = 0
  assert.deepEqual(await api.progress({ ...id, sinceCursor: 0 }), { sessionId: 's', agentId: 's', cursor: 8, steps: [], truncated: true })
  h.state.hasMore = false
  // 超过 limit 截取最新步骤。
  for (let i = 1; i <= 5; i++) h.add('turn/start', { turn: i })
  const limited = await api.progress({ ...id, limit: 2 })
  assert.deepEqual(limited.steps.map(s => s.seq), [12, 13])
  assert.equal(limited.truncated, true)
  assert.equal((await api.progress({ ...id, limit: 5 })).truncated, false)
  // 单条 text 超过 300 字符硬裁剪。
  h.events.length = 0
  h.add('assistant/message', { turn: 1, message: { content: [{ type: 'text', text: '长'.repeat(400) }] } })
  const clipped = await api.progress(id)
  assert.equal(clipped.steps[0].text.length, 300)
  assert.ok(clipped.steps[0].text.endsWith('…'))
  assert.equal(clipped.truncated, true)
  h.events.length = 0
  h.add('tool/call', { callId: 'c', name: 'bash', arguments: 'x'.repeat(400) })
  h.add('tool/result', { message: { toolCallId: 'c', isError: true, content: [{ type: 'text', text: 'y'.repeat(400) }] } })
  const tools = await api.progress(id)
  assert.equal(tools.steps[0].summary.length, 300)
  assert.equal(tools.steps[1].summary.length, 300)
  assert.equal(tools.truncated, true)
  // 历史步骤被裁剪时，sinceCursor 空增量不误报 truncated；跨游标的 tool/result 仍能回填 tool 名。
  const latestCursor = tools.cursor
  const emptyAfterClipped = await api.progress({ ...id, sinceCursor: latestCursor })
  assert.deepEqual(emptyAfterClipped.steps, [])
  assert.equal(emptyAfterClipped.truncated, false)
  h.add('tool/result', { message: { toolCallId: 'c', isError: false, content: [{ type: 'text', text: 'ok' }] } })
  const crossCursor = await api.progress({ ...id, sinceCursor: latestCursor })
  assert.deepEqual(crossCursor.steps.map(s => [s.type, s.tool, s.summary]), [['tool-result', 'bash', 'ok']])
  assert.equal(crossCursor.truncated, false)
  // 总 steps 序列化超过 16 KB 时从最早步骤丢弃。
  h.events.length = 0
  for (let i = 0; i < 20; i++) h.add('assistant/message', { turn: 1, message: { content: [{ type: 'text', text: '长'.repeat(300) }] } })
  const sized = await api.progress({ ...id, limit: 50 })
  assert.ok(Buffer.byteLength(JSON.stringify(sized.steps)) <= 16 * 1024)
  assert.ok(sized.steps.length > 10 && sized.steps.length < 20, String(sized.steps.length))
  assert.equal(sized.steps.at(-1).seq, h.state.cursor)
  assert.equal(sized.truncated, true)
})

test('configure 运行态热改 model 与单独改 effort：复用 verify 校验、写入会话 selection、不改全局默认', async t => {
  const h = titleHost(), api = operations(h.ctx, { handoffMs: 5000, poll: 5000 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  assert.deepEqual(h.agent.model.current(), selection)
  let selects = 0
  const select = h.agent.model.select
  h.agent.model.select = (m) => { selects++; select(m) }
  // 仅传 model：由 verify() 回落至该模型的 defaultEffort。
  h.ctx.llm.resolveModelInfo = () => ({ reasoning: { defaultEffort: 'high', efforts: [{ id: 'high' }, { id: 'max' }] } })
  // 宿主解析调用配置时为未指定强度的模型补齐默认强度。
  h.ctx.llm.resolveCallConfig = (m) => ({ reasoningEffort: 'high', ...m })
  h.state.running = true
  const running = await api.configure({ ...id, model: 'zai/glm' })
  assert.deepEqual(running.selection, { provider: 'zai', model: 'glm', reasoningEffort: 'high' })
  assert.deepEqual(h.agent.model.current(), running.selection)
  assert.equal(running.status, 'running')
  assert.equal(running.handedOffCount, 0)
  assert.equal(h.prompts.length, 1)
  // 等待审批时单独改 effort：沿用会话当前 provider/model，挂起项不转交。
  const pending = h.listeners.get('approval/request')({ agent: h.agent, toolName: 'bash', callId: 'a' }, () => 'next')
  const effortOnly = await api.configure({ ...id, effort: 'max' })
  assert.deepEqual(effortOnly.selection, { provider: 'zai', model: 'glm', reasoningEffort: 'max' })
  assert.equal(effortOnly.status, 'input-required')
  assert.equal(effortOnly.pendingDetails.length, 1)
  await api.respond({ ...id, interactionId: effortOnly.pendingDetails[0].interactionId, decision: 'reject' })
  assert.equal(await pending, 'rejected')
  // 空闲时组合修改模型、强度与其他配置。
  h.state.running = false
  h.finish()
  const idle = await api.configure({ ...id, model: 'zai/glm', effort: 'high', autoHandoff: false })
  assert.deepEqual(idle.selection, { provider: 'zai', model: 'glm', reasoningEffort: 'high' })
  assert.equal(idle.autoHandoff, false)
  assert.equal(idle.status, 'completed')
  assert.equal(selects, 3)
  // 未改模型时同样返回会话已记录的 selection。
  const untouched = await api.configure({ ...id, interactionMode: 'desktop' })
  assert.deepEqual(untouched.selection, idle.selection)
  assert.equal(selects, 3)
  assert.equal(h.ctx.sessionController.selectModel, undefined)
  // 换模型校验进行期间持有会话锁：并发的 resume 被互斥拒绝。
  let release, entered
  const started = new Promise(r => { entered = r })
  const info = h.ctx.llm.resolveModelInfo
  h.ctx.llm.resolveModelInfo = async (...args) => { entered(); await new Promise(r => { release = r }); return info(...args) }
  const configuring = api.configure({ ...id, model: 'zai/glm', effort: 'max' })
  await started
  await assert.rejects(api.resume({ ...id, prompt: '继续' }), /submission is already in progress/)
  assert.equal((await api.progress(id)).steps.length > 0, true)
  release()
  assert.deepEqual((await configuring).selection, selection)
  assert.equal(h.prompts.length, 1)
})

test('configure 非法 model 或 effort 前置短路：不改权限、不切模式、不转交，报错文案中性', async t => {
  const h = titleHost(), api = operations(h.ctx, { handoffMs: 5000 })
  t.after(() => api.dispose())
  await api.dispatch(task)
  const pending = h.listeners.get('approval/request')({ agent: h.agent, toolName: 'bash', callId: 'a' }, () => 'next')
  h.ctx.get = key => ({
    permissionPresets: h.presets,
    commands: { execute: async (agent, command) => {
      h.presets.set(agent.session, command.slice('/permission '.length))
      return { result: { kind: 'success' } }
    } },
  })[key]
  for (const patch of [
    { model: 'x/y' }, { model: 'zai/glm', effort: 'low' }, { effort: 'low' },
    { effort: 'low', permission: 'auto', interactionMode: 'desktop' },
    { model: 'x/y', effort: 'max', permission: 'auto', interactionMode: 'desktop' },
  ]) await assert.rejects(api.configure({ ...id, ...patch }))
  h.ctx.llm.resolveCallConfig = () => ({ ...selection, model: 'other' })
  await assert.rejects(api.configure({ ...id, model: 'zai/glm', effort: 'max' }),
    (error) => error.message === 'Cannot verify model and reasoning effort.')
  const after = await api.status(id)
  assert.equal(after.permission, 'read-only')
  assert.equal(after.interactionMode, 'whaleport')
  assert.equal(after.autoHandoff, true)
  assert.equal(after.pendingDetails.length, 1)
  assert.deepEqual(h.changes, [])
  assert.deepEqual(h.agent.model.current(), selection)
  await api.respond({ ...id, interactionId: after.pendingDetails[0].interactionId, decision: 'reject' })
  assert.equal(await pending, 'rejected')
  // 会话没有当前模型时不能单独改强度。
  const current = h.agent.model.current
  h.agent.model.current = () => undefined
  await assert.rejects(api.configure({ ...id, effort: 'max' }), /model together with effort/)
  h.agent.model.current = current
  assert.deepEqual((await api.configure({ ...id, autoHandoff: true })).selection, selection)
})
test('validate 校验 configure 至少一项、autoHandoff 布尔与 sessions/progress limit 范围，共注册 15 个操作', () => {
  assert.equal(tools.length, 15)
  assert.deepEqual(tools.map(t => t.name), [
    'models', 'workspaces', 'permissions', 'dispatch', 'resume', 'respond', 'status', 'wait', 'result',
    'progress', 'sessions', 'stop', 'configure', 'preferences', 'setPreferences',
  ])
  assert.equal(tools.find(t => t.name === 'preferences').annotations.readOnlyHint, true)
  assert.equal(tools.find(t => t.name === 'setPreferences').annotations.readOnlyHint, false)
  assert.equal(tools.find(t => t.name === 'wait').annotations.readOnlyHint, false)
  validate('preferences', {})
  assert.throws(() => validate('preferences', { extra: 1 }))
  validate('setPreferences', { content: '', expectedVersion: null })
  validate('setPreferences', { content: 'hello', expectedVersion: '0123456789abcdef' })
  assert.throws(() => validate('setPreferences', { content: 'hello' }), /Missing expectedVersion/)
  assert.throws(() => validate('setPreferences', { expectedVersion: null }), /Missing content/)
  assert.throws(() => validate('setPreferences', { content: 'hello', expectedVersion: 'INVALID' }))
  assert.throws(() => validate('setPreferences', { content: 'hello', expectedVersion: '' }))
  assert.throws(() => validate('dispatch', { ...task, prompt: '   ' }))
  assert.throws(() => validate('configure', { ...id, autoHandoff: 1 }))
  validate('configure', { ...id, model: 'zai/glm' })
  validate('configure', { ...id, effort: 'max' })
  assert.throws(() => validate('progress', {}))
  validate('progress', id)
  for (const limit of [0, 51, 2.5, '10']) assert.throws(() => validate('progress', { ...id, limit }))
  validate('progress', { ...id, limit: 50, agentId: 'child', sinceCursor: 0 })
  for (const sinceCursor of [-1, 1.5, '1']) assert.throws(() => validate('progress', { ...id, sinceCursor }))
  assert.throws(() => validate('progress', { ...id, agentId: ' ' }))
  assert.throws(() => validate('progress', { ...id, unknown: 1 }))
  assert.equal(tools.find(t => t.name === 'progress').inputSchema.properties.limit.maximum, 50)
  assert.equal(tools.find(t => t.name === 'sessions').inputSchema.properties.limit.maximum, 100)
  assert.match(tools.find(t => t.name === 'progress').inputSchema.properties.limit.description, /steps/)
  assert.match(tools.find(t => t.name === 'configure').inputSchema.properties.effort.description, /alone/)
  assert.match(tools.find(t => t.name === 'dispatch').inputSchema.properties.effort.description, /Requires model/)
  assert.throws(() => validate('configure', id), /at least one/)
  assert.throws(() => validate('configure', { ...id, autoHandoff: 'yes' }))
  assert.throws(() => validate('configure', { ...id, permission: 1 }))
  validate('configure', { ...id, autoHandoff: true })
  validate('configure', { ...id, interactionMode: 'desktop' })
  assert.throws(() => validate('stop', {}))
  validate('stop', id)
  validate('stop', { ...id, agentId: 'c1' })
  assert.throws(() => validate('stop', { ...id, agentId: ' ' }))
  for (const limit of [0, 101, 2.5, '10']) assert.throws(() => validate('sessions', { limit }))
  validate('sessions', { limit: 100 })
  validate('sessions', {})
  assert.throws(() => validate('sessions', { unknown: 1 }))
  assert.throws(() => validate('sessions', { cwd: process.cwd(), workspaceId: 'w' }), /at most one of cwd and workspaceId/)
  validate('sessions', { workspaceId: 'w' })
  assert.throws(() => validate('sessions', { workspaceId: ' ' }))
  assert.throws(() => validate('dispatch', { ...task, autoHandoff: 1 }))
  assert.throws(() => validate('resume', { ...id, prompt: '继续', autoHandoff: 'no' }))
  assert.throws(() => validate('resume', { ...id, prompt: '继续', mode: 'invalid' }))
  validate('dispatch', { ...task, autoHandoff: false })
  validate('resume', { ...id, prompt: '继续', autoHandoff: false, mode: 'steer' })
  assert.equal(tools.find(t => t.name === 'wait').inputSchema.properties.timeoutMs.maximum, 1800000)
})

test('sessions 支持按 workspaceId 精确筛选并区分同主目录多工作区', async () => {
  const shared = process.cwd()
  const h = environmentHost([
    { id: 'ws-a', title: 'Alpha', path: shared, sessionIds: ['s-a'] },
    { id: 'ws-b', title: 'Beta', path: shared, sessionIds: ['s-b', 's-archived'] },
  ], { archivedSessionIds: ['s-archived'] })
  h.items.push(
    { sessionId: 's-a', cwd: shared, running: false, updatedAt: 3, projections: { values: { title: 'A' } } },
    { sessionId: 's-b', cwd: shared, running: true, updatedAt: 2, projections: { values: { title: 'B' } } },
    { sessionId: 's-archived', cwd: shared, running: false, updatedAt: 4, projections: { values: { title: 'Archived' } } },
    { sessionId: 's-orphan', cwd: shared, running: false, updatedAt: 1, projections: { values: { title: 'Orphan' } } },
  )
  const api = operations(h.ctx)
  const all = (await api.sessions({})).sessions
  assert.deepEqual(
    all.map((s) => [s.sessionId, s.workspaceId]),
    [['s-a', 'ws-a'], ['s-b', 'ws-b'], ['s-orphan', undefined]],
  )
  assert.equal(Object.hasOwn(all.find((s) => s.sessionId === 's-orphan'), 'workspaceId'), false)
  const onlyB = (await api.sessions({ workspaceId: 'ws-b' })).sessions
  assert.deepEqual(onlyB.map((s) => [s.sessionId, s.workspaceId]), [['s-b', 'ws-b']])
  const byCwd = (await api.sessions({ cwd: shared })).sessions
  assert.equal(byCwd.length, 3)
  await assert.rejects(api.sessions({ workspaceId: 'missing' }), /Unknown DSH workspaceId\./)
  await assert.rejects(api.sessions({ cwd: shared, workspaceId: 'ws-a' }), /at most one of cwd and workspaceId/)
})

test('preferences 读写、清空、逻辑版本一致性、CRLF/BOM 规范化、异常隔离与写锁复检', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'whale-pref-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'preferences.md')
  const h = titleHost()
  const api = operations(h.ctx)
  let writable = true
  const settings = { profile: 'desktop', isPreferencesWritable: () => writable, preferencesFile: file }

  // 1. 文件不存在：返回空串与 null 版本，permissions 带 preferencesVersion: null
  const empty = await api.preferences({}, undefined, settings)
  assert.deepEqual(empty, { content: '', version: null, editable: true, profile: 'desktop' })
  assert.equal((await api.permissions({}, undefined, settings)).preferencesVersion, null)

  // 2. 手工空文件与全空白文件：logic version 仍为 null，传 expectedVersion: null 可写入
  writeFileSync(file, '   \r\n\t  ', 'utf8')
  assert.deepEqual(await api.preferences({}, undefined, settings), { content: '', version: null, editable: true, profile: 'desktop' })
  const saved = await api.setPreferences({ content: '\uFEFF第一行\r\n第二行\r第三行', expectedVersion: null }, undefined, settings)
  assert.equal(saved.content, '第一行\n第二行\n第三行')
  assert.match(saved.version, /^[0-9a-f]{16}$/)
  assert.equal(saved.profile, 'desktop')
  assert.equal(saved.editable, true)
  assert.equal((await api.permissions({}, undefined, settings)).preferencesVersion, saved.version)

  // 3. 已有有效正文时传 null 拒绝覆盖
  await assert.rejects(
    api.setPreferences({ content: 'overwrite', expectedVersion: null }, undefined, settings),
    /Preferences changed/,
  )

  // 4. 正确版本可清空（删除文件）
  const cleared = await api.setPreferences({ content: '  \n ', expectedVersion: saved.version }, undefined, settings)
  assert.deepEqual(cleared, { content: '', version: null, editable: true, profile: 'desktop' })
  assert.equal((await api.permissions({}, undefined, settings)).preferencesVersion, null)

  // 5. 超过 16 KiB：writePreferences 拒绝；手工超限文件、超大文件与非普通文件均安全隔离
  const big = 'a'.repeat(PREFERENCES_MAX_BYTES + 1)
  await assert.rejects(api.setPreferences({ content: big, expectedVersion: null }, undefined, settings), /16 KiB/)
  // 原始因 CRLF 超过 16 KiB 但规范化后恰好等于 16 KiB：必须正常读取
  const crlfExact = 'a\r\n'.repeat(PREFERENCES_MAX_BYTES / 2)
  assert.ok(Buffer.byteLength(crlfExact, 'utf8') > PREFERENCES_MAX_BYTES)
  writeFileSync(file, crlfExact, 'utf8')
  assert.equal(Buffer.byteLength(readPreferences(file).content, 'utf8'), PREFERENCES_MAX_BYTES)
  writeFileSync(file, big, 'utf8')
  assert.throws(() => readPreferences(file), { code: 'PREFERENCES_TOO_LARGE' })
  writeFileSync(file, 'z'.repeat(PREFERENCES_MAX_BYTES * 2 + 100), 'utf8')
  assert.throws(() => readPreferences(file), { code: 'PREFERENCES_TOO_LARGE' })
  const permBig = await api.permissions({}, undefined, settings)
  assert.equal(permBig.preferencesError, 'PREFERENCES_TOO_LARGE')
  assert.equal(permBig.preferencesVersion, undefined)
  // 目录等非普通文件报错 PREFERENCES_UNREADABLE
  rmSync(file)
  mkdirSync(file)
  assert.throws(() => readPreferences(file), { code: 'PREFERENCES_UNREADABLE' })
  rmSync(file, { recursive: true })
  // 原有其他操作不受影响
  assert.ok(Array.isArray(api.workspaces()))
  assert.ok(Array.isArray(await api.models({})))

  // 6. 非法 UTF-8：读取报错且 permissions 返回 PREFERENCES_UNREADABLE
  writeFileSync(file, Buffer.from([0xff, 0xfe, 0xfd]))
  assert.throws(() => readPreferences(file), { code: 'PREFERENCES_UNREADABLE' })
  assert.equal((await api.permissions({}, undefined, settings)).preferencesError, 'PREFERENCES_UNREADABLE')
  rmSync(file)

  // 7. 并发写竞争：两个同版本写操作只有一个成功
  const results = await Promise.allSettled([
    api.setPreferences({ content: 'A', expectedVersion: null }, undefined, settings),
    api.setPreferences({ content: 'B', expectedVersion: null }, undefined, settings),
  ])
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal(results.filter(r => r.status === 'rejected').length, 1)
  const winnerVersion = results.find(r => r.status === 'fulfilled').value.version

  // 8. 等锁期间关闭外部写入开关：获取锁后复检拒绝
  let releaseHolder
  const holderReady = new Promise(resolve => {
    void withPreferencesLock(async () => {
      resolve()
      await new Promise(done => { releaseHolder = done })
    }, { lockFile: file + '.lock', retryMs: 10 })
  })
  await holderReady
  const pendingWrite = writePreferences({
    content: 'blocked-after-lock',
    expectedVersion: winnerVersion,
    file,
    checkWritable: () => {
      if (!writable) throw Error('External preference edits are disabled in WhalePort settings (desktop).')
    },
    lockOptions: { retryMs: 10, timeoutMs: 2000 },
  })
  writable = false
  releaseHolder()
  await assert.rejects(pendingWrite, /disabled in WhalePort settings \(desktop\)/)

  // 9. 锁被长期占用时超时报错
  let releaseTimeoutHolder
  const holdAgain = new Promise(resolve => {
    void withPreferencesLock(async () => {
      resolve()
      await new Promise(done => { releaseTimeoutHolder = done })
    }, { lockFile: file + '.lock', retryMs: 10 })
  })
  await holdAgain
  await assert.rejects(
    withPreferencesLock(() => {}, { lockFile: file + '.lock', retryMs: 10, timeoutMs: 60 }),
    /Preferences are busy/,
  )
  releaseTimeoutHolder()
})

test('跨进程写锁：存活 PID 超时不被抢占、死亡 PID 可恢复、不可删除陈旧锁按时报错不阻塞', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'whale-xproc-'))
  t.after(() => {
    try { chmodSync(dir, 0o700) } catch {}
    rmSync(dir, { recursive: true, force: true })
  })
  const file = join(dir, 'preferences.md')
  const lockFile = file + '.lock'
  const localUrl = new URL('../src/local.js', import.meta.url).href

  // 1. 两个独立子进程竞争写入同一 expectedVersion: null，其中进程 A 持锁超过 staleMs（50ms）也不得被抢占
  const worker = (content, pauseMs) => new Promise((resolve, reject) => {
    const script = `
      import { writePreferences } from ${JSON.stringify(localUrl)};
      try {
        const res = await writePreferences({
          content: ${JSON.stringify(content)},
          expectedVersion: null,
          file: ${JSON.stringify(file)},
          lockOptions: { staleMs: 50, timeoutMs: 2000, retryMs: 10 },
        });
        console.log(JSON.stringify({ ok: true, res }));
      } catch (e) {
        console.log(JSON.stringify({ ok: false, error: e.message }));
      }
    `
    const code = pauseMs > 0
      ? `
        import { withPreferencesLock, writePreferences } from ${JSON.stringify(localUrl)};
        import { writeFileSync } from 'node:fs';
        await withPreferencesLock(async () => {
          console.log('LOCKED');
          await new Promise(r => setTimeout(r, ${pauseMs}));
          writeFileSync(${JSON.stringify(file)}, ${JSON.stringify(content)}, 'utf8');
        }, { lockFile: ${JSON.stringify(lockFile)}, staleMs: 50, timeoutMs: 2000, retryMs: 10 });
        console.log(JSON.stringify({ ok: true }));
      `
      : script
    const cp = spawn(process.execPath, ['--input-type=module', '-e', code])
    let out = '', err = ''
    cp.stdout.on('data', d => { out += d })
    cp.stderr.on('data', d => { err += d })
    cp.on('error', reject)
    cp.on('close', exit => resolve({ exit, out, err }))
  })
  const holder = worker('A', 120)
  // 稍等让 holder 先拿到锁，再启动竞争进程 B（会在 holder 持锁超过 staleMs=50ms 后仍在等待）
  await new Promise(r => setTimeout(r, 30))
  const contender = await worker('B', 0)
  const holderRes = await holder
  assert.equal(holderRes.exit, 0, holderRes.err)
  assert.equal(contender.exit, 0, contender.err)
  const contenderJson = JSON.parse(contender.out.trim())
  assert.equal(contenderJson.ok, false)
  assert.match(contenderJson.error, /Preferences changed/)
  assert.equal(readPreferences(file).content, 'A')

  // 2. 死亡 PID 留下的陈旧锁可以正常恢复；两个独立子进程连续 20 轮并发恢复陈旧锁时，每轮必须恰好 1 成功 1 冲突
  writeFileSync(lockFile, JSON.stringify({ pid: 999999, nonce: 'dead', createdAt: Date.now() }), 'utf8')
  const recovered = await writePreferences({
    content: 'recovered',
    expectedVersion: readPreferences(file).version,
    file,
    lockOptions: { staleMs: 50, timeoutMs: 500, retryMs: 10 },
  })
  assert.equal(recovered.content, 'recovered')

  const raceDir = join(dir, 'stale-race')
  mkdirSync(raceDir)
  for (let i = 0; i < 20; i++) {
    const rFile = join(raceDir, `pref-${i}.md`)
    writeFileSync(rFile + '.lock', JSON.stringify({ pid: 999999, nonce: 'dead-' + i, createdAt: 0 }), 'utf8')
    const runRace = (val) => new Promise((resolve, reject) => {
      const code = `
        import { writePreferences } from ${JSON.stringify(localUrl)};
        try {
          const res = await writePreferences({ content: ${JSON.stringify(val)}, expectedVersion: null, file: ${JSON.stringify(rFile)} });
          console.log(JSON.stringify({ ok: true, res }));
        } catch (e) {
          console.log(JSON.stringify({ ok: false, error: e.message }));
        }
      `
      const cp = spawn(process.execPath, ['--input-type=module', '-e', code])
      let out = '', err = ''
      cp.stdout.on('data', d => { out += d })
      cp.stderr.on('data', d => { err += d })
      cp.on('error', reject)
      cp.on('close', exit => resolve({ exit, out, err }))
    })
    const [a, b] = await Promise.all([runRace('A-' + i), runRace('B-' + i)])
    assert.equal(a.exit, 0, a.err)
    assert.equal(b.exit, 0, b.err)
    const ja = JSON.parse(a.out.trim())
    const jb = JSON.parse(b.out.trim())
    const wins = [ja, jb].filter(x => x.ok)
    const losses = [ja, jb].filter(x => !x.ok)
    assert.equal(wins.length, 1, `round ${i}: expected exactly 1 winner, got ${a.out} / ${b.out}`)
    assert.match(losses[0].error, /Preferences changed/)
    assert.equal(readPreferences(rFile).content, wins[0].res.content)
  }

  // 3. 陈旧锁无法改名删除时（父目录只读），在 timeoutMs 内异步超时报错而不死循环阻塞
  const roDir = join(dir, 'ro')
  mkdirSync(roDir)
  t.after(() => { try { chmodSync(roDir, 0o700) } catch {} })
  const roLock = join(roDir, 'preferences.md.lock')
  writeFileSync(roLock, JSON.stringify({ pid: 999999, nonce: 'stuck', createdAt: 0 }), 'utf8')
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    chmodSync(roDir, 0o555)
    let ticks = 0
    const timer = setInterval(() => { ticks++ }, 15)
    const started = Date.now()
    try {
      await assert.rejects(
        withPreferencesLock(() => {}, { lockFile: roLock, staleMs: 10, timeoutMs: 80, retryMs: 10 }),
        /Preferences are busy/,
      )
    } finally {
      clearInterval(timer)
      chmodSync(roDir, 0o700)
    }
    assert.ok(Date.now() - started < 500, 'lock timeout should not hang')
    assert.ok(ticks >= 1, 'event loop should remain responsive while waiting for lock')
  }
})
