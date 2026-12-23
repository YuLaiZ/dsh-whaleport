import { randomUUID } from 'node:crypto'

export function questionsOf(items) {
  return JSON.parse(JSON.stringify(items.map(({ id, header, question, detail, options, multiSelect, intent }) =>
    ({ id, header, question, detail, options, multiSelect, intent }))))
}

export function answerOf(questions, input) {
  if (input.decision) throw Error('decision requires a tool approval.')
  let answers = input.answers
  if (!answers) {
    if (questions.length !== 1) throw Error('Use answers for multiple questions.')
    const { id, intent, options } = questions[0]
    if (input.approve !== undefined) {
      if (!['plan-review', 'approval'].includes(intent?.kind)) throw Error('This question has no approval intent.')
      const label = input.approve ? intent.approve :
        intent.reject ?? options?.find(o => o.label !== intent.approve)?.label
      if (!label) throw Error('No matching decision option.')
      answers = [{ id, selected: [label], custom: input.feedback }]
    } else answers = [{ id, selected: input.selected, custom: input.custom }]
  }
  if (answers.length !== questions.length) throw Error('Answer every question exactly once.')
  return { answers: answers.map(({ id, selected = [], custom }) => {
    const q = questions.find(item => item.id === id)
    if (!q) throw Error('Unknown question id: ' + id)
    if (!q.multiSelect && selected.length > 1) throw Error('Multiple selections are not allowed for ' + id)
    if (selected.some(label => !q.options?.some(o => o.label === label))) throw Error('Invalid option for ' + id)
    if (q.intent?.kind === 'approval' &&
        (questions.length !== 1 || q.multiSelect || selected.length !== 1 || custom))
      throw Error('Permission questions require one exact option and no custom text.')
    return custom ? { id, selected, custom } : { id, selected }
  }) }
}

async function preview(ctx, agent, detail, signal) {
  function read(records) {
    const match = records?.findLast(r => {
      const event = r.event ?? r
      if (event.type === 'tool/call') return event.data?.callId === detail.callId
      if (event.type === 'tool/ptc-dispatch-start' || event.type === 'tool/ptc-dispatch')
        return event.data?.subCallId === detail.callId
      return false
    })
    const raw = (match?.event ?? match)?.data?.arguments
    let args
    if (typeof raw === 'string') args = raw
    else if (raw !== undefined) {
      try {
        args = JSON.stringify(raw)
      } catch {
        // Ignore non-serializable tool arguments.
      }
    }
    if (!signal.aborted && typeof args === 'string') detail.toolArgumentsPreview =
      args.length > 1500 ? args.slice(0, 1500) + ' [truncated]' : args
  }
  try {
    const snapshot = agent.session?.snapshotEvents?.()
    if (snapshot) read(Array.isArray(snapshot) ? snapshot : await snapshot)
  } catch {
    // Fall back to the public event page if the snapshot is unavailable.
  }
  try {
    if (!signal.aborted && detail.toolArgumentsPreview === undefined) {
      const page = await ctx.sessionController.events({
        address: { kind: 'session', sessionId: detail.sessionId }, maxMessages: 50,
      }, signal)
      read(page.records)
    }
  } catch {
    // Preview is optional. Never delay or fail the approval.
  }
}

export function interactionGate(ctx, { handoffMs = 60000 } = {}) {
  const modes = new Map(), autoHandoff = new Map(), pending = new Map(), waiters = new Map()
  const off = []
  function rootSessionIdOf(agent) {
    if (!agent) return
    const header = agent.session?.header
    try {
      const root = ctx.subagents?.rootOf?.(agent)
      if (root?.id) return root.id
    } catch {
      // The runtime owner may already have been released.
    }
    return (header?.origin === 'subagent' ? header.parentSession : undefined) ?? agent.session?.id ?? agent.id
  }
  function notify(id) {
    for (const wake of waiters.get(id) ?? []) wake()
  }
  function waitForActivity(id, signal) {
    return new Promise(resolve => {
      if (signal.aborted) return resolve()
      const group = waiters.get(id) ?? new Set()
      waiters.set(id, group)
      function wake() {
        signal.removeEventListener('abort', wake)
        group.delete(wake)
        if (!group.size) waiters.delete(id)
        resolve()
      }
      group.add(wake)
      signal.addEventListener('abort', wake, { once: true })
    })
  }
  function disarm(entry) {
    clearTimeout(entry.handoffTimer)
    entry.handoffTimer = undefined
  }
  // 按原 createdAt 计算剩余时间；已领取或已持有定时器的挂起项不重复开启。
  function arm(entry) {
    const { rootSessionId, interactionId, createdAt } = entry.detail
    if (entry.claimed || entry.handoffTimer !== undefined || autoHandoff.get(rootSessionId) === false) return
    entry.handoffTimer = setTimeout(() => {
      entry.handoffTimer = undefined
      if (!pending.has(interactionId) || entry.claimed || autoHandoff.get(rootSessionId) === false) return
      if (entry.remove()) entry.handoff()
    }, Math.max(0, handoffMs - (Date.now() - createdAt)))
  }
  function hold(req, next, approval) {
    const { agent, signal } = req
    const rootSessionId = rootSessionIdOf(agent)
    if (modes.get(rootSessionId) !== 'whaleport') return next()
    const sessionId = agent.session?.id ?? agent.id
    const interactionId = randomUUID()
    const detail = {
      source: 'whaleport', interactionId, sessionId, agentId: agent.id ?? sessionId, rootSessionId,
      isSubagent: sessionId !== rootSessionId, createdAt: Date.now(), answerableRemotely: true,
    }
    return new Promise((resolve, reject) => {
      function cancel(code = 'ASK_ABORTED') {
        if (approval) resolve('cancelled')
        else {
          const message = code === 'ASK_CANCELLED' ? 'Question cancelled.' : 'Question aborted.'
          reject(Object.assign(Error(message), { name: 'UserQuestionError', code }))
        }
      }
      if (signal?.aborted) return cancel()
      if (approval) {
        const { toolName, callId, reason, displayReason } = req
        Object.assign(detail, { kind: 'approval', toolName, callId, reason, displayReason })
      } else {
        const questions = questionsOf(req.questions)
        const kind = questions.some(q => q.intent?.kind === 'plan-review') ? 'plan-review' : 'question'
        Object.assign(detail, { kind, questions, callId: req.wait?.callId, timed: !!req.wait?.timed })
      }
      function remove() {
        if (!pending.delete(interactionId)) return false
        disarm(entry)
        entry.stopPreview?.()
        signal?.removeEventListener('abort', abort)
        notify(rootSessionId)
        return true
      }
      function abort() {
        if (remove()) cancel()
      }
      function handoff() {
        try { resolve(next()) } catch (error) { reject(error) }
      }
      const entry = { detail, claimed: false, handoffTimer: undefined, remove, resolve, cancel, abort, handoff }
      pending.set(interactionId, entry)
      arm(entry)
      signal?.addEventListener('abort', abort, { once: true })
      if (approval && detail.callId) {
        const lookup = new AbortController()
        const work = preview(ctx, agent, detail, lookup.signal)
        // A synchronous snapshot already populated the detail. Only readers wait for async lookups.
        if (detail.toolArgumentsPreview === undefined) {
          entry.ready = new Promise(done => {
            function finish() {
              if (lookup.signal.aborted) return
              clearTimeout(timer)
              entry.ready = entry.stopPreview = undefined
              lookup.abort()
              done()
              if (pending.has(interactionId)) notify(rootSessionId)
            }
            const timer = setTimeout(finish, 150)
            entry.stopPreview = finish
            work.then(finish)
          })
        }
      }
      notify(rootSessionId)
    })
  }
  if (typeof ctx.on === 'function') {
    off.push(ctx.on('approval/request', (req, next) => hold(req, next, true), { prepend: true }))
    off.push(ctx.on('user-questions/request', (req, next) => hold(req, next, false), { prepend: true }))
  }
  function respond(input) {
    const { interactionId, sessionId, handoffToDesktop, decision, cancel } = input
    const entry = pending.get(interactionId)
    if (!entry) return
    const { rootSessionId, kind, questions } = entry.detail
    if (rootSessionId !== sessionId) throw Error('Interaction belongs to another session.')
    let value
    if (!handoffToDesktop) {
      if (kind === 'approval') {
        if (!decision) throw Error('Tool approval requires decision.')
        value = { 'allow-once': 'allowed-once', reject: 'rejected', cancel: 'cancelled' }[decision]
      } else if (!cancel) value = answerOf(questions, input)
    }
    const receipt = { sessionId, interactionId, source: 'whaleport', kind }
    if (handoffToDesktop) {
      entry.remove()
      entry.handoff()
      return { ...receipt, settled: 'handed-off-to-desktop', handedOffToDesktop: true, status: 'handed-off' }
    }
    entry.remove()
    if (cancel) entry.cancel('ASK_CANCELLED')
    else entry.resolve(value)
    return { ...receipt, settled: cancel ? 'cancelled' : decision ? value : 'answered', status: 'responded' }
  }
  return {
    modes, autoHandoff, respond, notify, waitForActivity,
    async awaitPreviews(id, signal) {
      const lookups = [...pending.values()].filter(e => e.detail.rootSessionId === id && e.ready)
      if (!lookups.length || signal.aborted) return
      await new Promise(resolve => {
        signal.addEventListener('abort', resolve, { once: true })
        Promise.all(lookups.map(e => e.ready)).then(() => {
          signal.removeEventListener('abort', resolve)
          resolve()
        })
      })
    },
    listPending(id) {
      return [...pending.values()].filter(e => e.detail.rootSessionId === id).map(e => structuredClone(e.detail))
    },
    claim(rootSessionId, interactionIds) {
      for (const interactionId of interactionIds) {
        const entry = pending.get(interactionId)
        if (!entry || entry.detail.rootSessionId !== rootSessionId) continue
        entry.claimed = true
        disarm(entry)
      }
    },
    handoffSession(rootSessionId) {
      let handedOffCount = 0
      for (const [, entry] of [...pending]) {
        if (entry.detail.rootSessionId !== rootSessionId) continue
        if (!entry.remove()) continue
        handedOffCount++
        entry.handoff()
      }
      return handedOffCount
    },
    setAutoHandoff(rootSessionId, enabled) {
      autoHandoff.set(rootSessionId, enabled)
      for (const entry of pending.values()) {
        if (entry.detail.rootSessionId !== rootSessionId) continue
        if (enabled) arm(entry)
        else disarm(entry)
      }
    },
    autoHandoffOf(rootSessionId) {
      return autoHandoff.get(rootSessionId) ?? (modes.get(rootSessionId) === 'whaleport' ? true : undefined)
    },
    releaseAll() {
      const entries = [...pending.values()]
      modes.clear()
      autoHandoff.clear()
      for (const entry of entries) {
        if (entry.remove()) entry.handoff()
      }
      for (const id of waiters.keys()) notify(id)
    },
    dispose() {
      modes.clear()
      autoHandoff.clear()
      for (const entry of pending.values()) entry.abort()
      for (const id of waiters.keys()) notify(id)
      for (const remove of off.splice(0)) if (typeof remove === 'function') remove()
    },
  }
}
