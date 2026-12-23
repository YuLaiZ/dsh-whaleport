import { titleSettings } from './local.js'
import { interactionGate, questionsOf, answerOf } from './gate.js'
import { effortController, resolveAdaptiveTargets } from './effort.js'
import { validate } from './tools.js'
import { realpathSync } from 'node:fs'
import { isAbsolute } from 'node:path'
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
function check(expected, actual) {
  if (!actual || ['provider', 'model', 'reasoningEffort'].some((k) => expected[k] !== actual[k]))
    throw Error('Cannot verify model and reasoning effort. Task not sent.')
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
function outcome(records) {
  const events = records.map((r) => r.event)
  const last = events.findLast((e) => e.type === 'turn/end' || e.type === 'turn/start')
  if (!last || last.type !== 'turn/end') return { status: 'unknown' }
  const { turn, reason } = last.data
  if (reason.kind !== 'completed') return { status: 'failed', reason: reason.kind }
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

export function operations(ctx, { poll = 1000, grace = 4000, fallbackMs = 8000, effort: effortOptions } = {}) {
  const { llm, sessionController: controller, workspaceRegistry } = ctx
  const gate = interactionGate(ctx)
  const adaptive = effortController(ctx, effortOptions)
  let releaseVersion = 0
  function modeOf(id) {
    const interactionMode = gate.modes.get(id)
    return interactionMode ? { interactionMode } : {}
  }
  const effortOf = (id) => adaptive.describe(id)
  const titles = titleTracker(ctx, controller, fallbackMs)
  const permissionOf = agent => {
    const permission = agent && ctx.get?.('permissionPresets')?.current(agent.session)
    return permission ? { permission } : {}
  }
  async function permissions({ sessionId } = {}) {
    let agent
    if (sessionId !== undefined) {
      const resolved = await controller.resolveAgent(text(sessionId, 'sessionId'))
      agent = resolved.agent
      if (!agent) throw resolved.error ?? Error('Session unavailable.')
      requireRoot(agent.session.header)
    }
    const presets = ctx.get?.('permissionPresets')
    if (!presets) return { available: false, defaultPreset: null, options: [] }
    const { defaultPreset, options } = presets.catalog()
    const result = { available: true, defaultPreset, options }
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
  const submitting = new Set()
  const workspaces = () => workspaceRegistry.list().map(({ id, path, title }) => ({ id, path, title }))

  const requireRoot = ({ origin }) => {
    if (origin === 'side' || origin === 'subagent') throw Error('Only top-level sessions are supported.')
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
      pending, pendingDetails, ...modeOf(sessionId), ...effortOf(sessionId),
    }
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
    return { ...base, ...outcome(page.records) }
  }

  async function send(input, fresh, settings) {
    // A submission spanning a service stop must not restore interception.
    const version = releaseVersion
    const { cwd, model, effort, effortMode, fallbackEffort, prompt, interactionMode } = input
    if (interactionMode !== undefined && !['whaleport', 'desktop'].includes(interactionMode))
      throw Error('Invalid interactionMode.')
    if (effortMode !== undefined && !['fixed', 'adaptive'].includes(effortMode))
      throw Error('Invalid effortMode.')
    if (fallbackEffort !== undefined) text(fallbackEffort, 'fallbackEffort')
    if (effortMode === 'fixed' && fallbackEffort !== undefined)
      throw Error('fallbackEffort cannot be used when effortMode is fixed.')
    if (fresh && fallbackEffort !== undefined && effortMode !== 'adaptive')
      throw Error('fallbackEffort requires effortMode "adaptive".')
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
    if (!fresh && fallbackEffort !== undefined && effortMode === undefined && !adaptive.has(sessionId))
      throw Error('fallbackEffort requires effortMode "adaptive".')
    let target
    let plannedAdaptive
    if (fresh || model !== undefined) {
      const [provider, ...rest] = text(model, 'model').split('/')
      target = { provider: text(provider, 'provider'), model: text(rest.join('/'), 'model') }
      if (effort !== undefined) target.reasoningEffort = text(effort, 'effort')
      target = await verify(llm, target)
      if (effortMode === 'adaptive') {
        const info = await metadata(llm, target.provider, target.model)
        const baseEffort = target.reasoningEffort ?? info.defaultEffort
        const { highEffort, lowEffort } = resolveAdaptiveTargets(info, baseEffort, fallbackEffort)
        plannedAdaptive = { provider: target.provider, model: target.model, highEffort, lowEffort }
      } else if (effortMode === 'fixed' || !fresh) {
        plannedAdaptive = null
      }
    } else if (effort !== undefined) throw Error('Specify model together with effort.')
    if (fresh) {
      const path = isAbsolute(text(cwd, 'cwd')) && physical(cwd)
      const matches = workspaces().filter((w) => path && physical(w.path) === path)
      if (matches.length !== 1) throw Error('Provide an absolute root path matching exactly one DSH workspace.')
      sessionId = text((await controller.create({ workspaceId: matches[0].id })).sessionId, 'sessionId')
    }
    if (submitting.has(sessionId)) throw Error('A submission is already in progress.')
    submitting.add(sessionId)
    const previousMode = gate.modes.get(sessionId)
    const previousAdaptive = adaptive.snapshot(sessionId)
    try {
      requireWritable(sessionId)
      const { agent, error } = await controller.resolveAgent(sessionId)
      if (!agent) throw error ?? Error('Session unavailable.')
      requireRoot(agent.session.header)
      if (!target) target = await verify(llm, { ...agent.model.current() })
      if (plannedAdaptive === undefined) {
        if (effortMode === 'adaptive' || (effortMode === undefined && fallbackEffort !== undefined && adaptive.has(sessionId))) {
          const info = await metadata(llm, target.provider, target.model)
          const baseEffort = target.reasoningEffort ?? info.defaultEffort
          const { highEffort, lowEffort } = resolveAdaptiveTargets(info, baseEffort, fallbackEffort)
          plannedAdaptive = { provider: target.provider, model: target.model, highEffort, lowEffort }
        } else if (effortMode === 'fixed') {
          plannedAdaptive = null
        }
      }
      if (!fresh && ['running', 'input-required'].includes((await status({ sessionId })).status))
        throw Error('Session busy. Wait or handle pending input in DSH.')
      requireWritable(sessionId)
      // controller.selectModel 会写入手动新建会话的默认值。
      agent.model.select({ ...target })
      check(target, agent.model.current())
      if (permission && (fresh || presets.current(agent.session) !== permission)) {
        const commands = !fresh && ctx.get?.('commands')
        if (typeof commands?.execute === 'function') {
          const execution = await commands.execute(agent, '/permission ' + permission, [], AbortSignal.timeout(30000))
          if (!execution) throw Error('Permission command unavailable.')
          if (execution.result?.kind === 'error') throw Error(execution.result.text || 'Permission change failed.')
        } else {
          if (!fresh) presets.resolve(permission)
          await presets.set(agent.session, permission)
        }
      }
      const details = permissionOf(agent)
      if (requested) {
        titles.cancel(sessionId)
        const renamed = await controller.rename({ sessionId, title: requested })
        details.title = text(renamed.title, 'title')
        details.titleTruncated = details.title !== requested
      } else if (fresh) titles.track(sessionId, prefix)
      const requestId = randomUUID()
      if (version === releaseVersion && (fresh || interactionMode)) gate.modes.set(sessionId, interactionMode ?? 'whaleport')
      if (plannedAdaptive) adaptive.set(sessionId, plannedAdaptive)
      else if (plannedAdaptive === null) adaptive.delete(sessionId)
      const receipt = await controller.prompt(
        { sessionId, requestId, mode: 'queue', content: [{ type: 'text', text: prompt }] },
        AbortSignal.timeout(30000),
      )
      if (!receipt.accepted) throw Error('DSH did not confirm receipt.')
      return { sessionId, requestId, status: 'accepted', selection: target, ...details, ...modeOf(sessionId), ...effortOf(sessionId) }
    } catch (e) {
      if (version === releaseVersion && previousMode) gate.modes.set(sessionId, previousMode)
      else gate.modes.delete(sessionId)
      adaptive.restore(sessionId, previousAdaptive)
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
        if (snapshot.status === 'input-required') return snapshot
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
      if (timer.aborted) return { sessionId, status: 'timeout', ...modeOf(sessionId), ...effortOf(sessionId), ...permissionOf(ctx.agents.get(sessionId)) }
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
  return {
    models,
    workspaces,
    permissions,
    respond,
    releaseInteractions() {
      releaseVersion++
      gate.releaseAll()
    },
    dispose() {
      gate.dispose()
      adaptive.dispose()
      titles.dispose()
    },
    dispatch: (i, signal, settings) => send(i, true, settings),
    resume: (i, signal, settings) => send(i, false, settings),
    status,
    wait,
    result: status,
  }
}
