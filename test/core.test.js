import test from 'node:test'
import assert from 'node:assert/strict'
import { host, selection, task, titleHost } from './host.js'
import { answerOf } from '../src/gate.js'
import { validate } from '../src/tools.js'
import { operations } from '../src/core.js'
const id = { sessionId: 's' }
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

test('无权限服务仍校验顶层会话，非法参数与改名失败均拒发', async () => {
  const h = titleHost(), api = operations(h.ctx)
  for (const patch of [{ permission: 'custom' }, { permission: 'unknown' }, { title: '\0' }, { client: ' ' }])
    await assert.rejects(api.dispatch({ ...task, ...patch }))
  delete h.ctx.get
  assert.deepEqual(await api.permissions(id), { available: false, defaultPreset: null, options: [] })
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
