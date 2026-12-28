export const selection = { provider: 'zai', model: 'glm', reasoningEffort: 'max' }
export const task = { cwd: process.cwd(), model: 'zai/glm', effort: 'max', prompt: '审查\n并说明' }
export function host() {
  const events = [],
    childEvents = new Map(),
    prompts = [],
    children = [],
    jobs = [],
    pending = [],
    items = [],
    cancels = [],
    interrupts = []
  const state = { running: false, pendingInput: [], queue: [], cursor: 0, hasMore: false }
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
  // 第三个参数为子代理会话 ID 时写入该子代理的事件流；seq 全局递增以模拟同一宿主日志。
  const streamOf = (sessionId) => {
    if (sessionId === undefined) return events
    let stream = childEvents.get(sessionId)
    if (!stream) childEvents.set(sessionId, stream = [])
    return stream
  }
  const add = (type, data, sessionId) =>
    streamOf(sessionId).push({ type: 'event', event: { type, data, time: Date.now(), seq: ++state.cursor } })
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
      // subagent 地址读取对应子代理事件流；hasMore 由测试通过 state.hasMore 控制。
      events: ({ address } = {}) => ({
        records: address?.kind === 'subagent' ? childEvents.get(address.childSessionId) ?? [] : events,
        cursor: state.cursor,
        hasMore: state.hasMore === true,
      }),
      prompt: (r) => {
        prompts.push(r)
        return { accepted: true }
      },
      list: async () => ({ items }),
      cancel: (r) => {
        cancels.push(r)
        return { accepted: true }
      },
    },
    subagents: {
      capacityOf: () => ({ running: 0 }),
      listDescendants: () => children,
      interrupt: (id, authority) => { interrupts.push({ id, authority }) },
    },
    jobs: { list: (id) => jobs.filter((j) => j.owner === id) },
    typertGateway: { getPendingRemoteEvents: () => pending },
  }
  return { ctx, agent, events, childEvents, add, finish, state, prompts, children, jobs, pending, items, cancels, interrupts }
}

// DSH 0.4 模拟宿主。directories 每项为字符串主目录（向后兼容），或 { path, additional, sessionIds, title, id } 对象；
// 环境资源以主目录为首项，附加目录紧随其后。options.archivedSessionIds 指定已归档会话。
export function environmentHost(directories, { archivedSessionIds } = {}) {
  const h = host()
  const spec = (entry, i) => (typeof entry === 'string' ? { path: entry } : entry)
  const workspaces = directories.map((entry, i) => {
    const { sessionIds = [], title = 'Project ' + i, id = 'w' + i } = spec(entry, i)
    return { id, title, defaultEnvironmentId: 'env' + i, sessionIds }
  })
  const environments = new Map(workspaces.map((w, i) => {
    const { path, additional = [] } = spec(directories[i], i)
    return [w.defaultEnvironmentId, { id: w.defaultEnvironmentId, resources: [path, ...additional].map(dir => ({ kind: 'dir', path: dir })) }]
  }))
  h.ctx.workspaceRegistry.list = () => workspaces
  h.ctx.workspaceRegistry.environments = {
    mainDirectory: id => environments.get(id).resources[0].path,
    get: id => environments.get(id),
  }
  if (archivedSessionIds) h.ctx.workspaceRegistry.archivedSessionIds = archivedSessionIds
  return h
}

export function titleHost() {
  const h = host()
  const listeners = new Map()
  const titles = [], changes = [], replies = [], active = []
  const agents = new Map([['s', h.agent]])
  const headers = new Map([['s', h.agent.session.header]])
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
    // 同一事件可被多个跟踪器监听，按注册顺序依次调用。
    const previous = listeners.get(key)
    const merged = previous ? (...args) => { previous(...args); fn(...args) } : fn
    listeners.set(key, merged)
    return () => { if (listeners.get(key) === merged) listeners.delete(key) }
  }
  h.ctx.agents.get = (id) => agents.get(id)
  h.ctx.sessionQuery.observeSession = (sessionId) => {
    // 已卸载的会话仍可冷读 header，只有从未存在的会话才报错。
    if (!headers.has(sessionId)) throw Error('Session not found: ' + sessionId)
    return { header: headers.get(sessionId), [Symbol.dispose]() {} }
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
  const fire = (type, data, session = h.agent.session) => listeners.get('session/event')?.(session, { type, data })
  const emit = (kind, title) => fire(title === undefined ? kind : 'session/title', { title, source: { kind } })
  const release = (session = h.agent.session) => listeners.get('session/disposed')?.(session)
  // 注册一个归属 parentSession 的子代理 Agent，供 session/event 归属判断使用。
  const childAgent = (sessionId, parentSession = 's') => {
    const child = { id: sessionId, session: { id: sessionId, header: { origin: 'subagent', parentSession, cwd: process.cwd() } } }
    agents.set(sessionId, child)
    headers.set(sessionId, child.session.header)
    return child
  }
  return { ...h, active, replies, listeners, titles, changes, presets, emit, fire, release, childAgent, agents, headers }
}
