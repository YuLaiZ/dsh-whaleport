import { inspectPreferences, readPreferences, titleSettings, writePreferences } from './local.js'
import { interactionGate, questionsOf, answerOf } from './gate.js'
import { validate } from './tools.js'
import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

const text = (s, name) => {
  if (typeof s !== 'string' || !s.trim()) throw Error('Missing or invalid ' + name)
  return s
}
function physical(path) {
  try {
    return realpathSync(path)
  } catch {
    return null
  }
}
// 派发目标必须是存在的目录：普通文件、不存在或无法 stat 的路径都视为无效。
function directory(path) {
  const resolved = physical(path)
  if (!resolved) return null
  try {
    return statSync(resolved).isDirectory() ? resolved : null
  } catch {
    return null
  }
}
// 匹配优先级：主目录精确、附加目录精确、主目录祖先、附加目录祖先。
const RANK = { 'main-exact': 0, 'additional-exact': 1, 'main-ancestor': 2, 'additional-ancestor': 3 }
// 同一工作区多条命中只保留优先级最高、同级最贴近 target 的一条。
const nearest = (a, b) =>
  RANK[a.match] - RANK[b.match] || a.distance - b.distance || b.matchedDirectory.length - a.matchedDirectory.length
// 候选排序：先按优先级，同为祖先时最近者优先，同级保持注册表顺序。
const ordered = (a, b) =>
  RANK[a.match] - RANK[b.match] ||
  (RANK[a.match] >= RANK['main-ancestor'] ? nearest(a, b) : 0) ||
  a.index - b.index
// 每个工作区相对物理路径 target 的最佳命中。路径段边界判断保证 /a/b 不会把 /a/bc 视为子目录；
// 无法解析为物理路径的主目录或附加目录跳过。
function locate(list, target) {
  const hits = []
  list.forEach((workspace, index) => {
    const found = []
    const consider = (kind, dir) => {
      const matchedDirectory = physical(dir)
      if (!matchedDirectory) return
      const rel = relative(matchedDirectory, target)
      if (rel === '') found.push({ match: kind + '-exact', matchedDirectory, distance: 0 })
      else if (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))
        found.push({ match: kind + '-ancestor', matchedDirectory, distance: rel.split(sep).length })
    }
    consider('main', workspace.workspacePath)
    for (const dir of workspace.workspaceAdditionalDirectories ?? []) consider('additional', dir)
    if (found.length) hits.push({ workspace, index, ...found.sort(nearest)[0] })
  })
  return hits
}
const candidate = ({ workspace, match, matchedDirectory }) => ({
  workspaceId: workspace.workspaceId,
  workspaceTitle: workspace.workspaceTitle,
  workspacePath: workspace.workspacePath,
  ...('workspaceAdditionalDirectories' in workspace ? { workspaceAdditionalDirectories: workspace.workspaceAdditionalDirectories } : {}),
  match,
  matchedDirectory,
  sessionCount: workspace.sessionCount,
})
function check(expected, actual) {
  if (!actual || ['provider', 'model', 'reasoningEffort'].some((k) => expected[k] !== actual[k]))
    throw Error('Cannot verify model and reasoning effort.')
}
async function metadata(llm, p, m) {
  const info = await llm.resolveModelInfo(p, m)
  return {
    model: p + '/' + m,
    efforts: info.reasoning?.efforts?.map((e) => e.id) ?? [],
    defaultEffort: info.reasoning?.defaultEffort,
  }
}
async function verify(llm, target) {
  const { provider: p, model: m, reasoningEffort: e } = target
  if (!(await llm.isModelInCatalog(p, m))) throw Error('Model not in the current catalog.')
  const info = await metadata(llm, p, m)
  if (e !== undefined && !info.efforts.includes(e)) throw Error('Unsupported reasoning effort.')
  const actual = await llm.resolveCallConfig({ ...target })
  const expected = { ...target }
  if (e === undefined && info.defaultEffort !== undefined) expected.reasoningEffort = info.defaultEffort
  check(expected, actual)
  return expected
}
// 仅白名单透传宿主 LlmFailure 已定义的字段，语义判断交给调用方。
function sanitizeFailure(raw) {
  if (!raw || typeof raw !== 'object') return undefined
  const out = {}
  if (typeof raw.message === 'string') out.message = raw.message
  if (typeof raw.code === 'string') out.code = raw.code
  if (typeof raw.status === 'number') out.status = raw.status
  if (typeof raw.providerRetryAfterMs === 'number') out.providerRetryAfterMs = raw.providerRetryAfterMs
  if (typeof raw.requestId === 'string') out.requestId = raw.requestId
  if (typeof raw.offloadImages === 'number') out.offloadImages = raw.offloadImages
  return Object.keys(out).length ? out : undefined
}
// progress 只返回裁剪后的步骤摘要：单条文本与总步骤数据均有硬上限，防止大段输出撑爆调用方上下文。
const STEP_TEXT_LIMIT = 300
const STEP_BYTES_LIMIT = 16 * 1024
function textOf(blocks) {
  return (Array.isArray(blocks) ? blocks : [])
    .filter((c) => c?.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text)
    .join('')
}
function stringify(value) {
  if (typeof value === 'string') return value
  if (value === undefined || value === null) return ''
  try {
    return JSON.stringify(value) ?? ''
  } catch {
    return ''
  }
}
// 将一页已落盘事件映射为紧凑步骤；超出 300 字符的文本追加省略号并标记 truncated。
// 先用整页 tool/call 建表（保证跨游标的 tool/result 仍能回填 tool），再按 sinceCursor 过滤后再裁剪。
function stepSummaries(records, sinceCursor) {
  const truncated = { value: false }
  const clip = (value) => {
    if (value.length <= STEP_TEXT_LIMIT) return value
    truncated.value = true
    return value.slice(0, STEP_TEXT_LIMIT - 1) + '…'
  }
  const names = new Map()
  for (const { event } of records) if (event.type === 'tool/call') names.set(event.data?.callId, event.data?.name)
  const steps = []
  for (const { event } of records) {
    const { type, data = {}, seq, time } = event
    if (sinceCursor !== undefined && seq <= sinceCursor) continue
    const base = { seq, time }
    if (type === 'turn/start') steps.push({ ...base, type: 'turn-start', turn: data.turn })
    else if (type === 'assistant/message') {
      const text = textOf(data.message?.content)
      // 纯 thinking 或纯工具调用的消息没有可读文本，不产出空步骤。
      if (text.trim()) steps.push({ ...base, type: 'assistant', text: clip(text) })
    } else if (type === 'tool/call') {
      const summary = clip(stringify(data.arguments))
      steps.push({ ...base, type: 'tool-call', tool: data.name, ...(summary ? { summary } : {}) })
    } else if (type === 'tool/result') {
      const callId = data.message?.toolCallId ?? data.message?.source?.callId
      const tool = names.get(callId)
      const reason = typeof data.error?.reason === 'string' ? data.error.reason : ''
      const summary = clip([textOf(data.message?.content), reason].filter(Boolean).join('\n'))
      steps.push({
        ...base, type: 'tool-result', isError: Boolean(data.message?.isError),
        // 对应 tool/call 落在窗口外时无法回填工具名，仅保留 callId 供调用方关联。
        ...(tool ? { tool } : callId !== undefined ? { callId } : {}),
        ...(summary ? { summary } : {}),
      })
    } else if (type === 'job/registered') {
      const summary = clip(stringify(data.label))
      // 宿主 JobRegisteredData 没有 status 字段，注册即 registered。
      steps.push({ ...base, type: 'job', kind: data.kind, status: 'registered', ...(summary ? { summary } : {}) })
    } else if (type === 'job/settled') {
      const summary = clip(stringify(data.detail ?? data.label))
      steps.push({ ...base, type: 'job', kind: data.kind, status: data.status, ...(summary ? { summary } : {}) })
    } else if (type === 'llm/retry') {
      const errorCode = data.failure?.code
      const summary = clip(stringify(data.failure?.message))
      steps.push({ ...base, type: 'retry', retry: data.retry, ...(errorCode ? { errorCode } : {}), ...(summary ? { summary } : {}) })
    } else if (type === 'turn/end') {
      const reason = data.reason?.kind
      const summary = reason === 'error' ? clip(stringify(data.reason?.error?.message)) : ''
      steps.push({ ...base, type: 'turn-end', reason, ...(summary ? { summary } : {}) })
    }
  }
  return { steps, truncated: truncated.value }
}
function outcome(records) {
  const events = records.map((r) => r.event)
  const last = events.findLast((e) => e.type === 'turn/end' || e.type === 'turn/start')
  if (!last || last.type !== 'turn/end') return { status: 'unknown' }
  const { turn, reason } = last.data
  if (reason.kind !== 'completed') {
    const error = reason.kind === 'error' ? sanitizeFailure(reason.error) : undefined
    return { status: 'failed', reason: reason.kind, ...(error ? { error } : {}) }
  }
  const answer = events.findLast(
    (e) =>
      e.type === 'assistant/message' &&
      e.data.turn === turn &&
      !e.data.interrupted &&
      e.data.message.content.some((c) => c.type === 'text' && c.text.trim()),
  )
  const reply = answer?.data.message.content
    .filter((c) => c.type === 'text')
    .map((c) => c.text)
    .join('')
  return reply ? { status: 'completed', reply } : { status: 'unknown' }
}

// 与宿主一致地清洗单行标题，字节截断交给 rename。
function cleanTitle(value) {
  return value
    .replace(/(?:\x1b\]|\x9d)(?:(?!\x07|\x1b\\)[\s\S])*(?:\x07|\x1b\\|$)/gu, '')
    .replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]|\x1b[@-_]/gu, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/gu, '')
    .replace(/\s+/gu, ' ').trim()
}
function titlePrefix(client, settings = {}) {
  const { titlePrefixEnabled, titlePrefixParts } = titleSettings(settings)
  if (!titlePrefixEnabled) return ''
  return titlePrefixParts.map(part => {
    if (part === 'whaleport') return '[WPort]'
    if (part === 'tool') return settings.source === 'cli' ? '[CLI]' : settings.source === 'mcp' ? '[MCP]' : '[HTTP]'
    let short = ''
    for (const ch of cleanTitle(typeof client === 'string' ? client : '').replace(/[[\]]/g, '').trim()) {
      if (Buffer.byteLength(short + ch) > 16) break
      short += ch
    }
    short = short.trim()
    if (!short) throw Error('Client name is required when the Client title prefix is enabled. Pass client (for example "Codex" or "Claude").')
    return '[' + short + ']'
  }).join('') + ' '
}
function prefixed(title, prefix) {
  return title.startsWith(prefix.trimEnd()) ? title : prefix + title
}

function titleTracker(ctx, controller, fallbackMs) {
  const pending = new Map()
  const off = []
  let disposed = false
  function cancel(id) {
    clearTimeout(pending.get(id)?.timer)
    pending.delete(id)
  }
  function finish(id, item) {
    // 延后一轮微任务，让同批用户改名和释放事件取消补写。
    queueMicrotask(async () => {
      if (pending.get(id) !== item) return
      cancel(id)
      const title = prefixed(item.title, item.prefix)
      if (title === item.title) return
      try {
        await controller.rename({ sessionId: id, title })
      } catch (e) {
        ctx.logger?.warn('WhalePort: ' + e.message)
      }
    })
  }
  if (typeof ctx.on === 'function' && typeof controller.rename === 'function') {
    off.push(ctx.on('session/disposed', session => cancel(session.id)))
    off.push(ctx.on('session/event', ({ id }, { type, data }) => {
      const item = pending.get(id)
      if (!item) return
      if (type !== 'session/title') return
      const kind = data.source?.kind
      if (kind === 'user') return cancel(id)
      if (!['provider', 'fallback'].includes(kind) || item.provider) return
      const title = cleanTitle(data.title)
      if (!title) return
      item.title = title
      item.provider = kind === 'provider'
      if (item.provider) finish(id, item)
      else item.timer ??= setTimeout(() => finish(id, item), fallbackMs)
    }))
  }
  return {
    track(id, prefix) {
      if (disposed || !off.length || !prefix) return
      cancel(id)
      pending.set(id, { prefix })
    },
    cancel,
    dispose() {
      disposed = true
      for (const id of pending.keys()) cancel(id)
      for (const remove of off.splice(0)) if (typeof remove === 'function') remove()
    },
  }
}

// 运行期重试与子代理终态错误：单 Map 按来源会话保存，随根任务生命周期清理。
function errorTracker(ctx, gate) {
  const records = new Map()
  const off = []
  function locate(session) {
    const sessionId = session?.id
    let rootSessionId
    const agent = ctx.agents?.get?.(sessionId)
    if (agent) {
      try { rootSessionId = ctx.subagents?.rootOf?.(agent)?.id } catch {
        // The runtime owner may already have been released.
      }
    }
    if (!rootSessionId && session?.header?.origin === 'subagent') rootSessionId = session.header.parentSession
    rootSessionId ??= sessionId
    return { rootSessionId, isSubagent: rootSessionId !== sessionId }
  }
  function keep(session, fields) {
    const record = { sessionId: session.id, ...locate(session), ...fields, reported: false }
    records.set(session.id, record)
    gate.notify(record.rootSessionId)
  }
  function list(rootSessionId, { skipRootTerminal = false } = {}) {
    return [...records.values()].filter(
      (r) => r.rootSessionId === rootSessionId && !(skipRootTerminal && !r.isSubagent && !r.retrying),
    )
  }
  function publicError(record) {
    const { sessionId, rootSessionId, isSubagent, retrying, retryId, error } = record
    const out = { sessionId, rootSessionId, isSubagent, retrying, error }
    if (retrying) out.retryId = retryId
    for (const key of ['retry', 'maxRetries', 'delayMs', 'provider']) if (record[key] !== undefined) out[key] = record[key]
    return out
  }
  // 传入 only（提交前的旧记录快照）时仅清除其中仍在的记录，快照之后到达的新错误保留。
  function clearRoot(rootSessionId, only) {
    const stale = only && new Set(only)
    for (const [key, record] of records) {
      if (record.rootSessionId !== rootSessionId || (stale && !stale.has(record))) continue
      records.delete(key)
    }
  }
  if (typeof ctx.on === 'function') {
    off.push(ctx.on('session/event', (session, { type, data }) => {
      const sessionId = session?.id
      if (!sessionId) return
      const previous = records.get(sessionId)
      if (type === 'llm/retry') {
        const error = sanitizeFailure(data.failure)
        if (!error) return
        if (
          previous?.retrying && previous.retryId === data.retryId &&
          previous.error.code === error.code && previous.error.status === error.status &&
          previous.error.message === error.message
        ) {
          // 同一重试链且错误未变：更新计数与最新诊断字段，保留已通知状态且不重复通知。
          Object.assign(previous, {
            retry: data.retry, maxRetries: data.maxRetries, delayMs: data.delayMs, provider: data.provider, error,
          })
          return
        }
        keep(session, {
          retrying: true, retryId: data.retryId, retry: data.retry, maxRetries: data.maxRetries,
          delayMs: data.delayMs, provider: data.provider, error,
        })
      } else if (type === 'turn/end') {
        if (previous?.retrying) records.delete(sessionId)
        const error = data.reason?.kind === 'error' ? sanitizeFailure(data.reason.error) : undefined
        if (error) keep(session, { retrying: false, error })
        // 明确成功即清除同一会话的旧失败（子代理重跑成功同样清理）；子代理其他终态保留到根任务结束。
        else if (previous && (data.reason?.kind === 'completed' || !locate(session).isSubagent)) records.delete(sessionId)
      } else if (type === 'step/start' || type === 'assistant/message' || type === 'turn/start') {
        // 根会话开始新回合即丢弃根自身旧失败；子代理终态失败保留到根任务结束。
        if (previous?.retrying || (previous && type === 'turn/start' && !locate(session).isSubagent)) records.delete(sessionId)
      }
    }))
    off.push(ctx.on('session/disposed', (session) => {
      const record = records.get(session?.id)
      if (record?.isSubagent || (!record && session?.header?.origin === 'subagent')) {
        // 子代理释放只清临时重试，终态失败保留到根任务结束。
        if (record?.retrying) records.delete(session.id)
      } else clearRoot(session?.id)
    }))
  }
  return {
    list, publicError, clearRoot,
    dispose() {
      for (const remove of off.splice(0)) if (typeof remove === 'function') remove()
      records.clear()
    },
  }
}

// 级联 stop 后按直接父会话抑制被中断子代理的 subagent-settled 通知自动反唤醒（覆盖多层嵌套）。
function settlementSuppressor(ctx, ttlMs = 30000) {
  const suppressed = new Map()
  const off = []
  function clear(sessionId) {
    const entry = suppressed.get(sessionId)
    if (!entry) return
    clearTimeout(entry.timer)
    suppressed.delete(sessionId)
  }
  function suppress(sessionId, ids) {
    if (!ids.length) return
    const existing = suppressed.get(sessionId)
    const children = existing?.children ?? new Set()
    for (const childId of ids) children.add(childId)
    clearTimeout(existing?.timer)
    const timer = setTimeout(() => suppressed.delete(sessionId), ttlMs)
    timer.unref?.()
    suppressed.set(sessionId, { children, timer })
  }
  function remove(parentId, childId) {
    const entry = suppressed.get(parentId)
    if (!entry) return
    entry.children.delete(childId)
    if (!entry.children.size) clear(parentId)
  }
  if (typeof ctx.on === 'function') {
    off.push(ctx.on('session/disposed', (session) => clear(session?.id)))
    off.push(ctx.on('agent/pre-step', ({ agent, messages, step }, next) => {
      const entry = suppressed.get(agent?.id)
      if (!entry) return next()
      if (
        step === 1 &&
        Array.isArray(messages) &&
        messages.length > 0 &&
        messages.every((m) => m?.source?.kind === 'subagent-settled' && entry.children.has(m.source?.senderSessionId))
      ) {
        return Promise.resolve({ kind: 'reject' })
      }
      clear(agent.id)
      return next()
    }, { prepend: true }))
  }
  return {
    suppress,
    remove,
    clear,
    dispose() {
      for (const removeListener of off.splice(0)) if (typeof removeListener === 'function') removeListener()
      for (const entry of suppressed.values()) clearTimeout(entry.timer)
      suppressed.clear()
    },
  }
}

export function operations(ctx, { poll = 1000, grace = 4000, fallbackMs = 8000, handoffMs, suppressMs = 30000 } = {}) {
  const { llm, sessionController: controller, workspaceRegistry } = ctx
  const gate = interactionGate(ctx, { handoffMs })
  let releaseVersion = 0
  function modeOf(id) {
    const interactionMode = gate.modes.get(id)
    return interactionMode ? { interactionMode } : {}
  }
  function autoOf(id) {
    const autoHandoff = gate.autoHandoffOf(id)
    return autoHandoff === undefined ? {} : { autoHandoff }
  }
  const titles = titleTracker(ctx, controller, fallbackMs)
  const errors = errorTracker(ctx, gate)
  const settlements = settlementSuppressor(ctx, suppressMs)
  const permissionOf = agent => {
    const permission = agent && ctx.get?.('permissionPresets')?.current(agent.session)
    return permission ? { permission } : {}
  }
  async function permissions({ sessionId } = {}, _signal, settings = {}) {
    let agent
    if (sessionId !== undefined) {
      const resolved = await controller.resolveAgent(text(sessionId, 'sessionId'))
      agent = resolved.agent
      if (!agent) throw resolved.error ?? Error('Session unavailable.')
      requireRoot(agent.session.header)
    }
    const prefState = inspectPreferences(settings.preferencesFile)
    const presets = ctx.get?.('permissionPresets')
    if (!presets) return { available: false, defaultPreset: null, options: [], ...prefState }
    const { defaultPreset, options } = presets.catalog()
    const result = { available: true, defaultPreset, options, ...prefState }
    if (agent) {
      const preset = presets.current(agent.session)
      result.current = { sessionId, preset }
      if (preset !== 'custom' && presets.names.includes(preset)) {
        const { sandbox, approval } = presets.resolve(preset)
        Object.assign(result.current, { sandbox, approval })
      }
    }
    return result
  }
  async function preferences(_input = {}, _signal, settings = {}) {
    const { content, version } = readPreferences(settings.preferencesFile)
    return {
      content,
      version,
      editable: Boolean(settings.isPreferencesWritable?.()),
      profile: settings.profile ?? 'desktop',
    }
  }
  async function setPreferences({ content, expectedVersion }, _signal, settings = {}) {
    const profile = settings.profile ?? 'desktop'
    const checkWritable = () => {
      if (!settings.isPreferencesWritable?.())
        throw Error(`External preference edits are disabled in WhalePort settings (${profile}).`)
    }
    const { content: nextContent, version } = await writePreferences({
      content,
      expectedVersion,
      file: settings.preferencesFile,
      checkWritable,
    })
    return {
      content: nextContent,
      version,
      editable: Boolean(settings.isPreferencesWritable?.()),
      profile,
    }
  }
  const submitting = new Set()
  // 统一的工作区视图。DSH 0.4（存在 defaultEnvironmentId 且 environments.get 可用）始终返回附加目录：
  // 取环境资源中的目录项，剔除主目录并按首次出现去重；DSH 0.3 省略该字段。sessionCount 排除已归档会话。
  const workspaces = () => workspaceRegistry.list().map((workspace) => {
    const modern = workspace.defaultEnvironmentId !== undefined && typeof workspaceRegistry.environments?.get === 'function'
    const path = workspace.defaultEnvironmentId === undefined
      ? workspace.path
      : workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)
    const archived = workspaceRegistry.archivedSessionIds ?? []
    return {
      workspaceId: workspace.id,
      workspaceTitle: workspace.title,
      workspacePath: path,
      ...(modern
        ? {
          workspaceAdditionalDirectories: (workspaceRegistry.environments.get(workspace.defaultEnvironmentId)?.resources ?? [])
            .filter((resource) => resource?.kind === 'dir' && typeof resource.path === 'string')
            .map((resource) => resource.path)
            .filter((dir, index, all) => dir !== path && all.indexOf(dir) === index),
        }
        : {}),
      sessionCount: (workspace.sessionIds ?? []).filter((id) => !archived.includes(id)).length,
    }
  })

  const requireRoot = ({ origin }) => {
    if (origin === 'side' || origin === 'subagent') throw Error('Only top-level sessions are supported.')
  }
  // 修改目标根会话权限；新建会话直接写入，已挂载会话优先走宿主斜杠命令以同步审批服务。
  async function applyPermission(agent, permission, fresh) {
    const presets = ctx.get?.('permissionPresets')
    if (!fresh && presets.current(agent.session) === permission) return
    const commands = !fresh && ctx.get?.('commands')
    if (typeof commands?.execute === 'function') {
      const execution = await commands.execute(agent, '/permission ' + permission, [], AbortSignal.timeout(30000))
      if (!execution) throw Error('Permission command unavailable.')
      if (execution.result?.kind === 'error') throw Error(execution.result.text || 'Permission change failed.')
    } else {
      if (!fresh) presets.resolve(permission)
      await presets.set(agent.session, permission)
    }
    if (presets.current(agent.session) !== permission) throw Error('Permission change did not take effect.')
  }
  function requireWritable(id) {
    if (workspaceRegistry.archivedSessionIds.includes(id)) throw Error('Restore the archived session first.')
  }
  async function familyOf(sessionId, signal) {
    text(sessionId, 'sessionId')
    const agent = ctx.agents.get(sessionId)
    if (agent) requireRoot(agent.session.header)
    else {
      const view = await ctx.sessionQuery.observeSession(sessionId, { signal, projectionMode: 'none' })
      try {
        requireRoot(view.header)
      } finally {
        view[Symbol.dispose]()
      }
    }
    const children = await ctx.subagents.listDescendants(sessionId, signal)
    const family = new Set([sessionId, ...children.map((c) => c.id)])
    return { agent, children, family }
  }
  function location(sessionId, rootSessionId) {
    return { sessionId, agentId: sessionId, rootSessionId, isSubagent: sessionId !== rootSessionId }
  }
  function desktop(family) {
    return (ctx.typertGateway?.getPendingRemoteEvents?.() ?? []).filter(e => family.has(e.agentId))
  }
  // 当前活跃子代理摘要：仅有本地 Session 或存在挂起交互的子代理；external 代理宿主恒报 inactive，不会列出。
  function activeSubagents(children, family, sessionId) {
    const waiting = new Set(gate.listPending(sessionId).filter((d) => d.isSubagent).map((d) => d.agentId))
    // desktop 项没有 isSubagent 字段，按 agentId 归属到子代理。
    for (const e of desktop(family)) if (e.agentId !== sessionId) waiting.add(e.agentId)
    return children
      .filter((c) => c.kind === 'child')
      .map((c) => {
        const state = waiting.has(c.id) ? 'waiting-input' : c.activity === 'running' ? 'running' : undefined
        if (!state) return undefined
        const name = c.path ?? c.name
        return { agentId: c.id, ...(name ? { name } : {}), ...(c.label ? { label: c.label } : {}), mode: c.mode, state }
      })
      .filter(Boolean)
  }
  async function continued(family, rootSessionId, signal) {
    if (!controller.projections) return []
    const items = []
    for (const sessionId of family) {
      if (!ctx.agents.get(sessionId)) continue
      const view = await controller.projections({ sessionId }, signal)
      for (const q of view?.values?.userQuestions?.active ?? []) {
        if (q.state !== 'continued') continue
        items.push({
          ...location(sessionId, rootSessionId), interactionId: null, source: 'continued', kind: 'question',
          callId: q.callId, timed: true, answerableRemotely: true, questions: questionsOf(q.questions),
        })
      }
    }
    return items
  }
  const desktopNote = 'Inspect and respond in the DSH interface for this instance.'
  async function respond(input, signal = AbortSignal.timeout(30000)) {
    validate('respond', input)
    const { sessionId, interactionId, callId } = input
    const { family } = await familyOf(sessionId, signal)
    if (interactionId) {
      const receipt = gate.respond(input)
      if (receipt) return receipt
    } else {
      if (!controller.projections) throw Error('Session projections unavailable.')
      const matches = (await continued(family, sessionId, signal)).filter(q => q.callId === callId)
      if (matches.length > 1) throw Error('Ambiguous continued callId.')
      if (matches.length) {
        const [item] = matches
        const service = ctx.get?.('userQuestions') ?? ctx.userQuestions
        const agent = ctx.agents.get(item.sessionId)
        if (!agent || !service?.answer) throw Error('Live user question service unavailable.')
        const accepted = await service.answer(agent, callId, answerOf(item.questions, input))
        if (!accepted) throw Error('Continued question already settled or unavailable.')
        return { sessionId, callId, source: 'continued', kind: 'question', settled: 'answered', status: 'responded' }
      }
    }
    if (desktop(family).length) throw Error(desktopNote)
    throw Error('Interaction not found in this session or already settled.')
  }
  async function status({ sessionId }, signal = AbortSignal.timeout(30000)) {
    const { agent, children, family } = await familyOf(sessionId, signal)
    const workflows = [...family].flatMap((id) =>
      ctx.jobs
        .list(id)
        .filter((j) => j.owner === id && j.kind === 'workflow')
        .map(({ id, owner, status, startedAt }) => ({ id, owner, status, startedAt })),
    )
    const state = await controller.state({ sessionId }, signal)
    const pending = [...state.pendingInput]
    const late = await continued(family, sessionId, signal)
    await gate.awaitPreviews(sessionId, signal)
    const pendingDetails = [...gate.listPending(sessionId), ...late]
    function addChildPending(agentId, event) {
      if (!pending.some(item => item.agentId === agentId && item.event === event)) {
        pending.push({ agentId, event })
      }
    }
    for (const item of pendingDetails) {
      if (item.source === 'continued') continue
      const kind = item.kind === 'approval' ? 'approval' : 'question'
      if (item.isSubagent) {
        addChildPending(item.agentId, kind === 'approval' ? 'approval/request' : 'user-questions/request')
      } else if (!pending.includes(kind)) {
        pending.push(kind)
      }
    }
    for (const { agentId, event } of desktop(family)) {
      if (agentId !== sessionId) addChildPending(agentId, event)
      const kind = event === 'approval/request' ? 'approval' : event === 'user-questions/request' ? 'question' : 'other'
      pendingDetails.push({
        ...location(agentId, sessionId), interactionId: null, source: 'desktop', kind,
        answerableRemotely: false, note: desktopNote,
      })
    }
    // 外部代理无本地 Session，树的占用槽位还覆盖启动和停止阶段。
    const root = ctx.agents.get(sessionId)
    const occupiedSlots = root ? ctx.subagents.capacityOf(root).running : 0
    const active = children.filter((c) => c.kind === 'child' && c.activity !== 'inactive').map((c) => c.id)
    const base = {
      sessionId,
      ...permissionOf(root ?? agent),
      cursor: state.cursor,
      activeChildren: active,
      occupiedSlots,
      workflows,
      pending, pendingDetails, ...modeOf(sessionId),
      ...autoOf(sessionId),
    }
    const runtimeErrors = errors.list(sessionId)
    if (runtimeErrors.length) base.runtimeErrors = runtimeErrors.map(errors.publicError)
    if (pending.length || pendingDetails.some(d => d.source !== 'continued')) return { ...base, status: 'input-required' }
    if (children.some((c) => c.kind === 'diagnostic')) throw Error('Cannot verify subagent status.')
    if (
      state.running ||
      state.queue?.some((q) => q.placement !== 'context') ||
      active.length ||
      occupiedSlots > 0 ||
      workflows.some((j) => !['completed', 'failed', 'killed'].includes(j.status))
    )
      return { ...base, status: 'running' }
    // 从最后一次 turn/start 取完整回合，长任务的 Workflow 注册可能很早。
    const page = await controller.events(
      {
        address: { kind: 'session', sessionId },
        maxMessages: Number.MAX_SAFE_INTEGER,
        turnWindow: { minTurns: 1, minMessages: 1 },
      },
      signal,
    )
    if (page.cursor !== state.cursor) return { ...base, status: 'running' }
    base.lastEventAt = page.records.at(-1)?.event.time
    const final = outcome(page.records)
    // 根回合终态失败已由 error 返回，优先保留完整模型错误并避免重复附带同一份根记录。
    if (final.error) {
      const rest = errors.list(sessionId, { skipRootTerminal: true })
      if (rest.length) base.runtimeErrors = rest.map(errors.publicError)
      else delete base.runtimeErrors
      return { ...base, ...final }
    }
    const start = page.records.findLastIndex((r) => r.event.type === 'turn/start')
    if (start >= 0) {
      // Agent 释放后 jobs.list 会丢弃已结算记录，按本回合的持久事件补齐。
      const jobs = new Map()
      for (const {
        event: { type, data },
      } of page.records.slice(start)) {
        if (
          (type === 'job/registered' || type === 'job/settled') &&
          data.kind === 'workflow' &&
          data.owner === sessionId
        )
          jobs.set(data.jobId, data.status)
      }
      for (const job of workflows) {
        if (jobs.has(job.id) || job.startedAt >= page.records[start].event.time) jobs.set(job.id, job.status)
      }
      const states = [...jobs.values()]
      if (states.some((s) => s === 'failed' || s === 'killed'))
        return { ...base, status: 'failed', reason: 'workflow' }
      if (states.some((s) => s !== 'completed')) return { ...base, status: 'unknown', reason: 'workflow' }
    }
    return { ...base, ...final }
  }

  async function send(input, fresh, settings) {
    // A submission spanning a service stop must not restore interception.
    const version = releaseVersion
    const { cwd, model, effort, prompt, interactionMode, autoHandoff } = input
    const delivery = fresh ? 'queue' : (input.mode ?? 'queue')
    if (!['queue', 'steer'].includes(delivery)) throw Error('Invalid mode.')
    if (fresh && (input.cwd !== undefined) === (input.workspaceId !== undefined)) throw Error('Specify exactly one of cwd and workspaceId.')
    if (interactionMode !== undefined && !['whaleport', 'desktop'].includes(interactionMode))
      throw Error('Invalid interactionMode.')
    if (autoHandoff !== undefined && typeof autoHandoff !== 'boolean') throw Error('Invalid autoHandoff.')
    text(prompt, 'prompt')
    const { permission, title, client } = input
    const presets = ctx.get?.('permissionPresets')
    if (permission !== undefined) {
      text(permission, 'permission')
      if (!presets) throw Error('Permission presets unavailable.')
      if (permission === 'custom' || !presets.names.includes(permission)) throw Error('Invalid permission preset.')
    }
    const prefix = fresh || title !== undefined ? titlePrefix(client, settings) : ''
    if (client !== undefined) text(client, 'client')
    let requested
    if (title !== undefined) {
      if (typeof controller.rename !== 'function') throw Error('Session rename unavailable.')
      requested = prefixed(text(cleanTitle(text(title, 'title')), 'title'), prefix)
    }
    let sessionId = fresh ? undefined : text(input.sessionId, 'sessionId')
    let workspaceId
    let target
    if (fresh || model !== undefined) {
      const [provider, ...rest] = text(model, 'model').split('/')
      target = { provider: text(provider, 'provider'), model: text(rest.join('/'), 'model') }
      if (effort !== undefined) target.reasoningEffort = text(effort, 'effort')
      target = await verify(llm, target)
    } else if (effort !== undefined) throw Error('Specify model together with effort.')
    if (fresh) {
      if (input.workspaceId) {
        const id = text(input.workspaceId, 'workspaceId')
        const match = workspaces().find((w) => w.workspaceId === id)
        if (!match) throw Error('Unknown DSH workspaceId.')
        workspaceId = match.workspaceId
      } else {
        // 恰好一个工作区以该路径为主目录时直接派发；否则全量召回四层命中并拒绝，不创建会话。
        const path = isAbsolute(text(cwd, 'cwd')) ? directory(cwd) : null
        if (!path) throw Error('Provide an absolute existing directory path for cwd.')
        const hits = locate(workspaces(), path).sort(ordered)
        const exact = hits.filter((h) => h.match === 'main-exact')
        if (exact.length === 1) workspaceId = exact[0].workspace.workspaceId
        else {
          const candidates = hits.map(candidate)
          const error = Error(
            exact.length
              ? 'Multiple DSH workspaces share this main directory. Retry with workspaceId.'
              : candidates.length
                ? 'No DSH workspace uses this path as its main directory. Review matching workspaces and retry with workspaceId.'
                : 'No DSH workspace covers this path. Register the directory in DSH or run workspaces to inspect available workspaces.',
          )
          if (candidates.length) error.workspaces = candidates
          throw error
        }
      }
      sessionId = text((await controller.create({ workspaceId })).sessionId, 'sessionId')
    }
    if (submitting.has(sessionId)) throw Error('A submission is already in progress.')
    submitting.add(sessionId)
    const previousMode = gate.modes.get(sessionId)
    const previousAuto = gate.autoHandoff.get(sessionId)
    try {
      requireWritable(sessionId)
      const { agent, error } = await controller.resolveAgent(sessionId)
      if (!agent) throw error ?? Error('Session unavailable.')
      requireRoot(agent.session.header)
      if (!target) target = await verify(llm, { ...agent.model.current() })
      const snap = !fresh ? await status({ sessionId }) : undefined
      if (!fresh) {
        if (delivery === 'queue' && ['running', 'input-required'].includes(snap.status))
          throw Error('Session busy. Wait or handle pending input in DSH.')
        if (delivery === 'steer') {
          if (snap.status === 'input-required')
            throw Error('Session is waiting for input. Handle pending input before steering.')
          if (snap.runtimeErrors?.some((e) => !e.isSubagent && e.retrying))
            throw Error('Session is retrying a failed request. Stop first before resuming.')
        }
      }
      requireWritable(sessionId)
      // controller.selectModel 会写入手动新建会话的默认值。
      agent.model.select({ ...target })
      check(target, agent.model.current())
      if (permission) await applyPermission(agent, permission, fresh)
      const details = permissionOf(agent)
      if (requested) {
        titles.cancel(sessionId)
        const renamed = await controller.rename({ sessionId, title: requested })
        details.title = text(renamed.title, 'title')
        details.titleTruncated = details.title !== requested
      } else if (fresh) titles.track(sessionId, prefix)
      const requestId = randomUUID()
      if (version === releaseVersion && (fresh || interactionMode)) gate.modes.set(sessionId, interactionMode ?? 'whaleport')
      if (version === releaseVersion && (fresh || autoHandoff !== undefined))
        gate.autoHandoff.set(sessionId, autoHandoff ?? true)
      // 只清除提交前已存在的旧错误；回执返回前新任务产生的错误不属于上一任务。
      const staleErrors = errors.list(sessionId)
      const receipt = await controller.prompt(
        { sessionId, requestId, mode: delivery, content: [{ type: 'text', text: prompt }] },
        AbortSignal.timeout(30000),
      )
      if (!receipt.accepted) throw Error('DSH did not confirm receipt.')
      if (!fresh) settlements.clear(sessionId)
      if (fresh || snap.status !== 'running') errors.clearRoot(sessionId, staleErrors)
      return {
        sessionId, requestId, status: 'accepted', selection: target, ...details, ...modeOf(sessionId), ...autoOf(sessionId),
        ...(!fresh && delivery === 'steer' ? { mode: 'steer' } : {}),
        ...(workspaceId ? { workspaceId } : {}),
        ...(settings?.profile ? { profile: settings.profile } : {}),
      }
    } catch (e) {
      if (version === releaseVersion && previousMode) gate.modes.set(sessionId, previousMode)
      else gate.modes.delete(sessionId)
      if (version === releaseVersion && previousAuto !== undefined) gate.autoHandoff.set(sessionId, previousAuto)
      else gate.autoHandoff.delete(sessionId)
      if (fresh) titles.cancel(sessionId)
      throw Error(sessionId + ' · ' + e.message)
    } finally {
      submitting.delete(sessionId)
    }
  }

  async function wait({ sessionId, timeoutMs = 30000 }, external) {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 1800000)
      throw Error('timeoutMs must be an integer from 1 to 1800000.')
    const timer = AbortSignal.timeout(timeoutMs)
    const signal = external ? AbortSignal.any([timer, external]) : timer
    let previous, since, cycle
    try {
      while (true) {
        cycle = new AbortController()
        const wakeSignal = AbortSignal.any([signal, cycle.signal])
        let changed = false
        const activity = gate.waitForActivity(sessionId, wakeSignal).then(() => { changed = true })
        const snapshot = await status({ sessionId }, signal)
        signal.throwIfAborted()
        // Recheck if a request arrived or settled while reading the snapshot.
        if (changed) {
          cycle.abort()
          continue
        }
        if (snapshot.status === 'input-required') {
          // 只有即将交付给调用方的交互才算已领取，只读查询不影响自动转交。
          if (!external?.aborted) {
            gate.claim(sessionId, snapshot.pendingDetails.map(d => d.interactionId).filter(Boolean))
          }
          return snapshot
        }
        // 未通知过的运行期/子代理错误优先于继续等待，仅标记本次快照实际包含的项。
        if (snapshot.runtimeErrors?.length) {
          const sameError = (r, item) =>
            r.sessionId === item.sessionId &&
            r.retrying === item.retrying &&
            r.retryId === item.retryId &&
            r.error?.code === item.error?.code &&
            r.error?.status === item.error?.status &&
            r.error?.message === item.error?.message
          const fresh = errors
            .list(sessionId, snapshot.error ? { skipRootTerminal: true } : {})
            .filter(r => !r.reported && snapshot.runtimeErrors.some(item => sameError(r, item)))
          if (fresh.length) {
            if (!external?.aborted) {
              for (const record of fresh) record.reported = true
            }
            // 返回与 status() 一致的完整活动错误列表，而不只是本次新增项。
            return snapshot
          }
        }
        const key = snapshot.status + ':' + snapshot.cursor
        if (key !== previous) {
          // 第一次看到已稳定的历史结果无需重新等满观察期。运行转空闲仍须重新观察。
          since =
            previous === undefined ? Math.min(snapshot.lastEventAt ?? Date.now(), Date.now()) : Date.now()
          previous = key
        }
        if (snapshot.status !== 'running' && Date.now() - since >= grace) return snapshot
        const delay = snapshot.status === 'running' ? poll : Math.min(poll, grace - (Date.now() - since))
        await Promise.race([activity, sleep(delay, null, { signal: wakeSignal })])
        cycle.abort()
        signal.throwIfAborted()
      }
    } catch (e) {
      if (timer.aborted) return { sessionId, status: 'timeout', ...modeOf(sessionId), ...autoOf(sessionId), ...permissionOf(ctx.agents.get(sessionId)) }
      throw e
    } finally {
      cycle?.abort()
    }
  }
  async function models({ provider } = {}) {
    const routes = provider ? [provider] : llm.listProviders().map((p) => p.id)
    return Promise.all(
      routes.map(async (p) => {
        try {
          const list = await llm.listModels(p)
          return { provider: p, models: await Promise.all(list.map(({ id }) => metadata(llm, p, id))) }
        } catch {
          return { provider: p, error: 'Catalog or metadata unavailable.' }
        }
      }),
    )
  }
  async function sessions({ cwd, workspaceId, query, limit = 20 } = {}, signal) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw Error('limit must be an integer from 1 to 100.')
    if (cwd !== undefined && workspaceId !== undefined)
      throw Error('Specify at most one of cwd and workspaceId.')
    const registered = workspaceRegistry.list()
    const sessionWorkspace = new Map()
    for (const workspace of registered) {
      for (const id of workspace.sessionIds ?? []) {
        if (!sessionWorkspace.has(id)) sessionWorkspace.set(id, workspace.id)
      }
    }
    let allowedIds
    if (workspaceId !== undefined) {
      const targetWorkspaceId = text(workspaceId, 'workspaceId')
      const workspace = registered.find((w) => w.id === targetWorkspaceId)
      if (!workspace) throw Error('Unknown DSH workspaceId.')
      allowedIds = new Set(workspace.sessionIds ?? [])
    }
    const path = cwd === undefined ? undefined : physical(text(cwd, 'cwd'))
    const needle = query === undefined ? undefined : text(query, 'query').toLowerCase()
    const archived = workspaceRegistry.archivedSessionIds
    const { items } = await controller.list({}, signal)
    const list = items
      .filter((item) => item.origin !== 'subagent' && item.origin !== 'side' && !archived.includes(item.sessionId))
      .filter((item) => allowedIds === undefined || allowedIds.has(item.sessionId))
      .filter((item) => path === undefined || (path !== null && path === physical(item.cwd)))
      .filter((item) => needle === undefined || (item.projections?.values?.title ?? '').toLowerCase().includes(needle))
      .slice(0, limit)
    return {
      sessions: list.map((item) => {
        // 仅读取已挂载的内存 Agent，绝不激活冷会话。
        const agent = ctx.agents.get(item.sessionId)
        const ownerWorkspaceId = sessionWorkspace.get(item.sessionId)
        return {
          sessionId: item.sessionId,
          title: item.projections?.values?.title ?? '',
          cwd: item.cwd,
          ...(ownerWorkspaceId !== undefined ? { workspaceId: ownerWorkspaceId } : {}),
          running: item.running,
          updatedAt: item.updatedAt,
          ...modeOf(item.sessionId),
          ...autoOf(item.sessionId),
          ...(agent ? permissionOf(agent) : {}),
        }
      }),
    }
  }
  async function stop({ sessionId, agentId }, signal) {
    if (agentId !== undefined) {
      text(agentId, 'agentId')
      const { agent, children, family } = await familyOf(sessionId, signal)
      const entry = children.find((c) => c.id === agentId)
      if (!entry) throw Error('Subagent not found in this session tree.')
      if (entry.kind === 'diagnostic') throw Error('Cannot stop a subagent whose catalog is unreadable.')
      // 宿主 interrupt 返回 void 且 capacityOf 仅为树级计数；对 external 子代理属于基于 occupiedSlots > 0 的 best-effort。
      const targetActive = entry.mode === 'external'
        ? !!agent && (ctx.subagents.capacityOf?.(agent)?.running ?? 0) > 0
        : entry.activity !== 'inactive'
          || gate.listPending(sessionId).some((d) => d.agentId === agentId)
          || desktop(family).some((e) => e.agentId === agentId)
      if (targetActive && typeof ctx.subagents?.interrupt !== 'function')
        throw Error('Subagent interrupt unavailable.')
      if (targetActive) ctx.subagents.interrupt(agentId, { kind: 'user' })
      // 取消/中断已发出后再读取最新快照；同树存在无关 diagnostic 子代理时与 status() 保持一致直接报错。
      return {
        sessionId,
        accepted: targetActive,
        ...(targetActive ? { stoppedChildren: [agentId] } : { alreadyIdle: true }),
        ...(await status({ sessionId }, signal)),
      }
    }
    const { agent, children, family } = await familyOf(sessionId, signal)
    const state = await controller.state({ sessionId }, signal)
    // 宿主 pendingInput 不含 WhalePort 门控拦截的交互，根挂起项同样算根活跃。
    const rootActive = !!agent && (
      state.running ||
      state.pendingInput.length > 0 ||
      gate.listPending(sessionId).some((d) => !d.isSubagent)
    )
    if (rootActive) await controller.cancel({ sessionId })
    // 收集非空闲本地后代及存在挂起交互的子代理（含多层嵌套），默认级联中断。
    const activeIds = new Set(
      children.filter((c) => c.kind === 'child' && c.activity !== 'inactive').map((c) => c.id),
    )
    for (const d of gate.listPending(sessionId)) if (d.isSubagent) activeIds.add(d.agentId)
    for (const e of desktop(family)) if (e.agentId !== sessionId) activeIds.add(e.agentId)
    // 外部代理无本地 Session 且宿主恒报 inactive；仅在槽位有占用时纳入 best-effort 候选且不计入 stoppedChildren。
    const externalIds = agent && (ctx.subagents.capacityOf?.(agent)?.running ?? 0) > 0
      ? children.filter((c) => c.kind === 'child' && c.mode === 'external' && !activeIds.has(c.id)).map((c) => c.id)
      : []
    const parentOf = new Map(children.filter((c) => c.kind === 'child').map((c) => [c.id, c.parentId ?? sessionId]))
    const stoppedChildren = []
    let externalAttempted = false
    if (typeof ctx.subagents?.interrupt === 'function') {
      // 在发中断前按直接父会话分组登记抑制，防止同步/微任务到达的 subagent-settled 通知反唤醒根或中间父代理。
      const byParent = new Map()
      for (const childId of [...activeIds, ...externalIds]) {
        const parentId = parentOf.get(childId) ?? sessionId
        let list = byParent.get(parentId)
        if (!list) byParent.set(parentId, list = [])
        list.push(childId)
      }
      for (const [parentId, ids] of byParent) settlements.suppress(parentId, ids)
      for (const childId of activeIds) {
        try {
          ctx.subagents.interrupt(childId, { kind: 'user' })
          stoppedChildren.push(childId)
        } catch (e) {
          settlements.remove(parentOf.get(childId) ?? sessionId, childId)
          ctx.logger?.warn('WhalePort: ' + e.message)
        }
      }
      for (const childId of externalIds) {
        try {
          ctx.subagents.interrupt(childId, { kind: 'user' })
          externalAttempted = true
        } catch (e) {
          settlements.remove(parentOf.get(childId) ?? sessionId, childId)
          ctx.logger?.warn('WhalePort: ' + e.message)
        }
      }
    }
    const accepted = rootActive || stoppedChildren.length > 0 || externalAttempted
    const idle = !accepted && !rootActive && activeIds.size === 0 && externalIds.length === 0
    // 同树存在无关 diagnostic 子代理时与 status() 保持一致直接报错。
    return {
      sessionId,
      accepted,
      ...(idle ? { alreadyIdle: true } : {}),
      ...(stoppedChildren.length ? { stoppedChildren } : {}),
      ...(await status({ sessionId }, signal)),
    }
  }
  // 独立只读操作：不领取交互、不等待审批预览、不取消 60 秒自动转交计时。
  async function progress(input, signal = AbortSignal.timeout(30000)) {
    validate('progress', input)
    const { sessionId, agentId, sinceCursor } = input
    const limit = input.limit ?? 10
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw Error('limit must be an integer from 1 to 50.')
    const { children, family } = await familyOf(sessionId, signal)
    let address, targetAgentId = sessionId
    if (agentId !== undefined && agentId !== sessionId) {
      const entry = children.find((c) => c.id === agentId)
      if (!entry) throw Error('Subagent not found in this session tree.')
      if (entry.kind === 'diagnostic') throw Error('Cannot read a subagent whose catalog is unreadable.')
      if (entry.mode === 'external') throw Error('External subagents have no local session log.')
      address = { kind: 'subagent', parentSessionId: entry.parentId, childSessionId: entry.id, mode: entry.mode }
      targetAgentId = entry.id
    } else address = { kind: 'session', sessionId }
    // 不传 turnWindow：避免分页在当前回合边界提前停扫，截断跨回合的 sinceCursor 增量。
    const page = await controller.events({ address, maxMessages: 200 }, signal)
    const records = page.records ?? []
    const firstSeq = records[0]?.event.seq
    const { steps: extracted, truncated: clipped } = stepSummaries(records, sinceCursor)
    let steps = extracted, truncated = clipped
    // 窗口起点晚于 sinceCursor + 1 说明中间事件已被窗口丢弃，不承诺无遗漏。
    if (sinceCursor !== undefined && page.hasMore && (firstSeq === undefined || firstSeq > sinceCursor + 1)) truncated = true
    if (steps.length > limit) {
      steps = steps.slice(-limit)
      truncated = true
    }
    let bytes = Buffer.byteLength(JSON.stringify(steps))
    while (steps.length && bytes > STEP_BYTES_LIMIT) {
      steps.shift()
      bytes = Buffer.byteLength(JSON.stringify(steps))
      truncated = true
    }
    const lastActivityAt = records.at(-1)?.event.time
    const result = {
      sessionId, agentId: targetAgentId, cursor: page.cursor, steps, truncated,
      ...(lastActivityAt !== undefined ? { lastActivityAt } : {}),
    }
    if (targetAgentId === sessionId) {
      const active = activeSubagents(children, family, sessionId)
      if (active.length) result.activeSubagents = active
    }
    return result
  }
  async function configure(input, signal) {
    validate('configure', input)
    // A configure spanning a service stop must not restore interception.
    const version = releaseVersion
    const { sessionId, permission, interactionMode, autoHandoff, model, effort } = input
    if (interactionMode !== undefined && !['whaleport', 'desktop'].includes(interactionMode))
      throw Error('Invalid interactionMode.')
    if (permission !== undefined) {
      text(permission, 'permission')
      const presets = ctx.get?.('permissionPresets')
      if (!presets) throw Error('Permission presets unavailable.')
      if (permission === 'custom' || !presets.names.includes(permission)) throw Error('Invalid permission preset.')
    }
    // 与 send() 共用会话级互斥：避免并发提交失败回滚时覆盖本次已生效的配置，并提前到 resolveAgent 前加锁。
    if (submitting.has(sessionId)) throw Error('A submission is already in progress.')
    submitting.add(sessionId)
    try {
      requireWritable(sessionId)
      const { agent, error } = await controller.resolveAgent(sessionId)
      if (!agent) throw error ?? Error('Session unavailable.')
      requireRoot(agent.session.header)
      requireWritable(sessionId)
      // 模型与强度校验同样前置：任一失败立即短路，不改权限、不切交互模式、不转交挂起项。
      let target
      if (model !== undefined || effort !== undefined) {
        if (model !== undefined) {
          const [provider, ...rest] = text(model, 'model').split('/')
          target = { provider: text(provider, 'provider'), model: text(rest.join('/'), 'model') }
          if (effort !== undefined) target.reasoningEffort = text(effort, 'effort')
        } else {
          // 单独改强度：沿用会话当前模型，只替换 reasoningEffort。
          const current = agent.model?.current?.()
          if (!current?.provider || !current?.model) throw Error('Specify model together with effort.')
          target = { provider: current.provider, model: current.model, reasoningEffort: text(effort, 'effort') }
        }
        target = await verify(llm, target)
      }
      // 权限失败立即终止：不切换交互模式、不改 autoHandoff、不转交挂起项。
      if (permission !== undefined) await applyPermission(agent, permission, false)
      if (target) {
        // 写入根会话的 model/selection，不调用会修改全局默认模型的 controller.selectModel()。
        agent.model.select({ ...target })
        check(target, agent.model.current())
      }
      let handedOffCount = 0
      if (version === releaseVersion) {
        if (interactionMode !== undefined) gate.modes.set(sessionId, interactionMode)
        if (autoHandoff !== undefined) gate.setAutoHandoff(sessionId, autoHandoff)
        handedOffCount = interactionMode === 'desktop' ? gate.handoffSession(sessionId) : 0
      }
      // selection 表示会话已记录的选择，下一 step（空闲时为下次 resume）生效，不打断当前请求。
      const selection = agent.model?.current?.()
      return {
        sessionId,
        ...permissionOf(agent),
        ...(selection ? { selection } : {}),
        ...modeOf(sessionId),
        ...autoOf(sessionId),
        handedOffCount,
        ...(await status({ sessionId }, signal)),
      }
    } finally {
      submitting.delete(sessionId)
    }
  }
  return {
    models,
    workspaces,
    permissions,
    preferences,
    setPreferences,
    progress,
    respond,
    sessions,
    stop,
    configure,
    releaseInteractions() {
      releaseVersion++
      gate.releaseAll()
    },
    dispose() {
      gate.dispose()
      titles.dispose()
      errors.dispose()
      settlements.dispose()
    },
    dispatch: (i, signal, settings) => send(i, true, settings),
    resume: (i, signal, settings) => send(i, false, settings),
    status,
    wait,
    result: status,
  }
}
