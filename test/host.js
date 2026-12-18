export const selection = { provider: 'zai', model: 'glm', reasoningEffort: 'max' }
export const task = { cwd: process.cwd(), model: 'zai/glm', effort: 'max', prompt: '审查\n并说明' }
export function host() {
  const events = [],
    prompts = [],
    children = [],
    jobs = [],
    pending = []
  const state = { running: false, pendingInput: [], queue: [], cursor: 0 }
  let current
  const agent = {
    session: { header: { cwd: process.cwd() } },
    model: {
      current: () => current,
      select: (m) => {
        current = m
      },
    },
  }
  const add = (type, data) =>
    events.push({ type: 'event', event: { type, data, time: Date.now(), seq: ++state.cursor } })
  const finish = (kind = 'completed') => {
    add('turn/start', { turn: 1 })
    add('assistant/message', { turn: 1, message: { content: [{ type: 'text', text: '结果' }] } })
    add('turn/end', { turn: 1, reason: { kind } })
  }
  const ctx = {
    llm: {
      listProviders: () => [{ id: 'zai' }],
      listModels: () => [{ id: 'glm' }],
      isModelInCatalog: (p, m) => p === 'zai' && m === 'glm',
      resolveModelInfo: () => ({ reasoning: { efforts: [{ id: 'max' }] } }),
      resolveCallConfig: (m) => m,
    },
    agents: { get: () => agent },
    sessionQuery: {},
    workspaceRegistry: {
      archivedSessionIds: [],
      list: () => [{ id: 'w', path: process.cwd(), sessionIds: ['s'] }],
    },
    sessionController: {
      create: ({ workspaceId }) => ({ sessionId: workspaceId === 'w' ? 's' : null }),
      resolveAgent: () => ({ agent }),
      state: () => state,
      events: () => ({ records: events, cursor: state.cursor }),
      prompt: (r) => {
        prompts.push(r)
        return { accepted: true }
      },
    },
    subagents: { capacityOf: () => ({ running: 0 }), listDescendants: () => children },
    jobs: { list: (id) => jobs.filter((j) => j.owner === id) },
    typertGateway: { getPendingRemoteEvents: () => pending },
  }
  return { ctx, agent, events, add, finish, state, prompts, children, jobs, pending }
}

export function titleHost() {
  const h = host()
  const listeners = new Map()
  const titles = [], changes = [], replies = [], active = []
  h.ctx.sessionController.projections = () => ({ values: { userQuestions: { active } } })
  h.ctx.userQuestions = { answer(agent, callId, answer) { replies.push({ agent, callId, answer }); return true } }
  const names = ['read-only', 'workspace-write', 'auto']
  const presets = {
    names,
    catalog: () => ({ defaultPreset: names[0], options: names.map(value => ({ value, name: value })) }),
    current: session => session.preset ?? names[0],
    resolve: name => ({ sandbox: name, approval: 'ask' }),
    set(session, name) {
      changes.push(name)
      session.preset = name
    },
  }
  h.agent.session.id = 's'
  h.ctx.get = key => key === 'permissionPresets' ? presets : undefined
  h.ctx.on = (key, fn, options) => {
    if (key.endsWith('/request') && !options?.prepend) throw Error('Expected prepend')
    listeners.set(key, fn)
    return () => listeners.delete(key)
  }
  h.ctx.sessionController.rename = ({ title }) => {
    let value = ''
    for (const ch of title) {
      if (Buffer.byteLength(value + ch) > 80) break
      value += ch
    }
    titles.push(value)
    return { title: value }
  }
  const emit = (kind, title) => listeners.get('session/event')?.(h.agent.session, {
    type: title === undefined ? kind : 'session/title', data: { title, source: { kind } },
  })
  return { ...h, active, replies, listeners, titles, changes, presets, emit }
}
