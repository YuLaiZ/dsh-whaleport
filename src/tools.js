const string = { type: 'string', minLength: 1 }
const selected = { type: 'array', items: string, uniqueItems: true, minItems: 1 }
const flag = { type: 'boolean' }
const types = {
  timeoutMs: { type: 'integer', minimum: 1, maximum: 1800000 },
  interactionMode: { ...string, enum: ['whaleport', 'desktop'] },
  autoHandoff: flag,
  mode: { ...string, enum: ['queue', 'steer'] },
  limit: { type: 'integer', minimum: 1, maximum: 100 },
  sinceCursor: { type: 'integer', minimum: 0 },
  decision: { ...string, enum: ['allow-once', 'reject', 'cancel'] },
  approve: flag, cancel: { ...flag, enum: [true] }, handoffToDesktop: { ...flag, enum: [true] },
  selected,
  answers: { type: 'array', minItems: 1, items: {
    type: 'object', additionalProperties: false, required: ['id'], properties: { id: string, selected, custom: string },
  } },
}
const fields = {
  interactionMode: 'Route new interactions to WhalePort (dispatch default) or the DSH interface (value: desktop).',
  autoHandoff: 'Hand an unclaimed interaction to the DSH interface after 60 seconds (default true for new sessions).',
  interactionId: 'WhalePort ID from pendingDetails. Use instead of callId.',
  callId: 'Only for continued questions.',
  decision: "One-time tool approval decision. Never approve actions exceeding the caller session's own permission; escalate to the user instead.",
  answers: 'One answer per question, with its id and selected labels or custom text.',
  selected: 'Selected labels for a single question.',
  custom: 'Free text for a single question.',
  approve: "Approve or decline a plan or permission question. Never approve a permission upgrade exceeding the caller session's own permission; escalate to the user instead.",
  feedback: 'Optional feedback when declining a plan.',
  cancel: 'Cancel a blocking question.',
  handoffToDesktop: 'Transfer this interaction to the DSH interface once.',
  permission: "Session permission preset from permissions. Never use custom, and never exceed the caller session's own permission. Confirm the risk with the user before selecting a preset whose permissions option carries requiresConfirmation: true.",
  title: 'Explicit session title. Pins the title and disables automatic summaries. Limited to 80 UTF-8 bytes including the prefix.',
  client: 'Short caller name for client-based title prefixes.',
  cwd: 'Absolute existing directory path. Dispatches directly only when it matches exactly one workspace main directory; otherwise fails with ranked matching workspaces to retry with workspaceId. Mutually exclusive with workspaceId.',
  workspaceId: 'Exact DSH workspace ID returned by workspaces or a dispatch workspace mismatch error. Use instead of cwd.',
  query: 'Case-insensitive substring to match session titles.',
  limit: 'Maximum number of sessions to return (default 20).',
  model: 'Exact provider/model route returned by models.',
  effort: 'Reasoning effort ID supported by the selected model. Requires model.',
  provider: 'Provider ID to filter the model catalog.',
  prompt: 'Full task text, including line breaks and user constraints.',
  mode: 'Delivery mode for resume: queue (default, requires an idle session) or steer (inject into a running session at the next step without stopping active subagents).',
  sessionId: 'Top-level DSH session ID returned by dispatch.',
  agentId: 'Subagent session ID from activeSubagents. Reads that one subagent of the root session.',
  sinceCursor: 'Event cursor from an earlier progress call. Returns only later steps within the recent window.',
  timeoutMs: 'Wait budget in milliseconds (default 30000). On timeout, wait again with the same session ID.',
  content: 'Full Markdown preferences text, or empty string to clear. Maximum 16 KiB UTF-8.',
  expectedVersion: 'Current version from preferences, or null when no preferences are set yet.',
}
const readOnlyTools = new Set([
  'models', 'workspaces', 'permissions', 'status', 'result', 'progress', 'sessions', 'preferences',
])
// Per-operation field variants keep same-named parameters from sharing one schema or description.
const overrides = {
  progress: {
    limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum number of recent steps to return (default 10).' },
  },
  configure: {
    effort: { description: 'Reasoning effort ID supported by the selected or current model. Pass it alone to keep the current model.' },
  },
  stop: {
    agentId: { description: 'Optional subagent session ID in this session tree to interrupt without stopping the root turn or sibling subagents.' },
  },
  sessions: {
    cwd: { description: 'Absolute workspace path used to filter sessions.' },
    workspaceId: { description: 'Exact DSH workspace ID returned by workspaces. Mutually exclusive with cwd.' },
  },
  setPreferences: {
    content: { type: 'string', allowEmpty: true },
    expectedVersion: { type: ['string', 'null'], pattern: '^[0-9a-f]{16}$' },
  },
}
const definitions = {
  models: ['List DSH model routes and supported reasoning efforts.', [], ['provider']],
  workspaces: ['List registered DSH workspaces with IDs, main paths, additional directories (DSH 0.4), and unarchived session counts.', []],
  permissions: ["List available permission presets and optionally inspect a session. Options carrying requiresConfirmation: true need the user's risk confirmation before you select that preset.", [], ['sessionId']],
  dispatch: [
    'Create a top-level session and submit a task asynchronously. Save the returned sessionId.',
    ['model', 'prompt'],
    ['cwd', 'workspaceId', 'effort', 'permission', 'title', 'client', 'interactionMode', 'autoHandoff'],
  ],
  resume: [
    'Send a new instruction to an idle session, or steer a running session with mode: steer. Keeps its model by default. Use wait after a timeout.',
    ['sessionId', 'prompt'],
    ['model', 'effort', 'permission', 'title', 'client', 'interactionMode', 'autoHandoff', 'mode'],
  ],
  respond: [
    "Respond to one pending interaction. Supply exactly one locator and one action. Never approve actions exceeding the caller session's own permission; escalate to the user instead.",
    ['sessionId'],
    ['interactionId', 'callId', 'decision', 'answers', 'selected', 'custom', 'approve', 'feedback', 'cancel', 'handoffToDesktop'],
  ],
  status: ['Inspect the session, subagents, workflows, and pending input.', ['sessionId']],
  wait: [
    'Wait for the turn, subagents, and workflows to settle. Inspect pendingDetails for response options.',
    ['sessionId'],
    ['timeoutMs'],
  ],
  result: ['Read the latest session status and final reply when available.', ['sessionId']],
  progress: [
    'Read the latest step summaries of a root session, or of one subagent by agentId. Read-only: never claims interactions. Only the root lists activeSubagents.',
    ['sessionId'],
    ['limit', 'agentId', 'sinceCursor'],
  ],
  sessions: ['List top-level sessions by recent activity without activating cold ones.', [], ['cwd', 'workspaceId', 'query', 'limit']],
  stop: ['Cancel the active turn and active subagents of a session, or interrupt one subagent by agentId, and return its latest status.', ['sessionId'], ['agentId']],
  configure: [
    'Change permission, interactionMode, autoHandoff, model, or effort of a top-level session at runtime. Pass at least one.',
    ['sessionId'],
    ['permission', 'interactionMode', 'autoHandoff', 'model', 'effort'],
  ],
  preferences: [
    'Read user WhalePort dispatch preferences, current version, editability, and active instance profile.',
    [],
  ],
  setPreferences: [
    'Update or clear user WhalePort dispatch preferences with optimistic version checking. Requires explicit user request and external edit permission enabled in settings.',
    ['content', 'expectedVersion'],
  ],
}
export const tools = Object.entries(definitions).map(([name, [description, required, optional = []]]) => ({
  name,
  description,
  annotations: { readOnlyHint: readOnlyTools.has(name) },
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required,
    properties: Object.fromEntries(
      [...required, ...optional].map((key) => {
        const override = overrides[name]?.[key] ?? {}
        const base = override.allowEmpty ? { type: 'string' } : (types[key] ?? string)
        return [key, { description: fields[key], ...base, ...override }]
      }),
    ),
  },
}))
function check(schema, value, key) {
  const invalid = () => { throw Error('Invalid argument: ' + key) }
  if (schema.enum && !schema.enum.includes(value)) invalid()
  if (Array.isArray(schema.type)) {
    if (value === null) {
      if (schema.type.includes('null')) return
      invalid()
    }
    const nonNull = schema.type.filter((type) => type !== 'null')
    if (nonNull.length !== 1) invalid()
    return check({ ...schema, type: nonNull[0] }, value, key)
  }
  switch (schema.type) {
    case 'object':
      if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
      for (const field of schema.required) if (!Object.hasOwn(value, field)) throw Error('Missing ' + field)
      for (const [field, item] of Object.entries(value)) {
        if (!Object.hasOwn(schema.properties, field)) throw Error('Invalid argument: ' + field)
        check(schema.properties[field], item, field)
      }
      break
    case 'array':
      if (!Array.isArray(value) || value.length < (schema.minItems ?? 0)) invalid()
      if (schema.uniqueItems && new Set(value).size !== value.length) invalid()
      for (const item of value) check(schema.items, item, key)
      break
    case 'integer':
      if (!Number.isInteger(value) || value < schema.minimum || value > schema.maximum) invalid()
      break
    case 'boolean':
      if (typeof value !== 'boolean') invalid()
      break
    case 'string':
      if (typeof value !== 'string' || (!schema.allowEmpty && !value.trim())) invalid()
      if (schema.pattern && !new RegExp(schema.pattern).test(value)) invalid()
  }
}
export function validate(name, args) {
  const schema = tools.find(t => t.name === name)?.inputSchema
  if (!schema) throw Error('Unknown operation or invalid arguments.')
  check(schema, args, name)
  if (name === 'configure' && ['permission', 'interactionMode', 'autoHandoff', 'model', 'effort'].every((key) => args[key] === undefined))
    throw Error('Specify at least one of permission, interactionMode, autoHandoff, model and effort.')
  if (name === 'dispatch' && Boolean(args.cwd) === Boolean(args.workspaceId))
    throw Error('Specify exactly one of cwd and workspaceId.')
  if (name === 'sessions' && args.cwd !== undefined && args.workspaceId !== undefined)
    throw Error('Specify at most one of cwd and workspaceId.')
  if (name !== 'respond') return
  if (!!args.interactionId === !!args.callId) throw Error('Specify exactly one of interactionId and callId.')
  const actions = [args.decision, args.answers, args.selected || args.custom, args.approve, args.cancel, args.handoffToDesktop]
  if (actions.filter(value => value !== undefined).length !== 1)
    throw Error('Specify exactly one response action.')
  if (args.feedback && args.approve !== false) throw Error('Feedback requires approve: false.')
  if (args.callId && (args.cancel || args.decision || args.handoffToDesktop))
    throw Error('Cannot cancel, decide or hand off a continued question.')
  const answers = args.answers ?? (args.selected || args.custom ? [args] : [])
  if (new Set(answers.map(a => a.id)).size !== answers.length) throw Error('Duplicate answer id.')
  if (answers.some(a => !a.selected?.length && !a.custom)) throw Error('Each answer requires selected labels or custom text.')
}
