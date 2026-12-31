import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { resolveConnection, normalizeProfile, install } from '../src/local.js'
import { validate } from '../src/tools.js'
import pkg from '../package.json' with { type: 'json' }

const STDIN_LIMIT = 1024 * 1024
async function readStdin() {
  const chunks = []
  let total = 0
  for await (const chunk of process.stdin) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    total += buf.length
    if (total > STDIN_LIMIT) throw Error('Input on stdin exceeds 1 MiB.')
    chunks.push(buf)
  }
  return Buffer.concat(chunks, total).toString('utf8')
}

function parseJSON(value, source) {
  try {
    return JSON.parse(value)
  } catch {
    throw Error('Invalid JSON ' + source + '.')
  }
}

// A CLI wait may budget up to 24 hours or run until done. It is sent as slices of at most
// 240000 ms, and every slice passes the single-request validation shared by HTTP and MCP.
const budgetOf = (untilDone, remaining) => (untilDone ? 240000 : Math.min(remaining, 240000))
const sliceOf = (args, remaining) => ({ sessionId: args.sessionId, timeoutMs: budgetOf(args.untilDone, remaining) })
// Validation keeps every field so that unknown options are rejected; only the CLI-only untilDone
// is stripped and the total budget is replaced with a valid slice value.
const validationOf = ({ untilDone, ...args }) => ({ ...args, timeoutMs: budgetOf(untilDone, args.timeoutMs ?? 30000) })

async function call(name, args, signal, source = 'cli', profile, onProfile) {
  if (source === 'cli' && name === 'wait') validate('wait', validationOf(args))
  else validate(name, args)
  const { port, token, profile: selected } = resolveConnection(profile)
  onProfile?.(selected)
  if (name !== 'wait') return request(args, 30000)

  // Keep each HTTP wait below Undici's response header timeout.
  let remaining = args.timeoutMs ?? 30000
  const deadline = Date.now() + remaining
  while (true) {
    signal?.throwIfAborted()
    const slice = sliceOf(args, remaining)
    validate('wait', slice)
    const result = await request(slice, slice.timeoutMs)
    // Only a plain slice timeout continues; input, runtime errors and final states return at once.
    if (result.status !== 'timeout' || result.runtimeErrors?.length > 0) return result
    signal?.throwIfAborted()
    if (args.untilDone) continue
    remaining = deadline - Date.now()
    if (remaining <= 0) return result
  }

  async function request(body, timeoutMs) {
    const timer = AbortSignal.timeout(timeoutMs + 10000)
    const response = await fetch('http://127.0.0.1:' + port + '/v1/' + name, {
      method: 'POST',
      redirect: 'error',
      signal: signal ? AbortSignal.any([timer, signal]) : timer,
      headers: { 'X-WhalePort-Source': source, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch((e) => {
      if ((e.cause?.message ?? e.message ?? '').toLowerCase().includes('bad port'))
        throw Error(`Port ${port} is blocked by the HTTP client. Choose a different port in WhalePort settings (for example 17431 or 17432).`)
      if (e.name === 'TypeError') throw Error('Cannot reach WhalePort. Make sure DSH is running and check WhalePort settings.')
      throw e
    })
    const result = await response.json().catch(() => {
      throw Error('Unexpected response from WhalePort. Check the port in WhalePort settings.')
    })
    if (!response.ok) {
      const error = Error(result.error ?? 'Connection failed')
      if (Array.isArray(result.workspaces)) error.workspaces = result.workspaces
      throw error
    }
    return result
  }
}
async function main(argv) {
  let profile
  const valueOptions = new Set([
    '--cwd', '--workspace-id', '--provider', '--model', '--effort', '--prompt', '--permission', '--title', '--client', '--timeout-ms',
    '--query', '--limit', '--agent', '--since-cursor', '--content', '--expected-version',
    '--interaction-mode', '--interaction-id', '--call-id', '--decision', '--feedback', '--custom', '--answers-json', '--selected',
  ])
  for (let i = 0; i < argv.length && argv[i] !== '--'; i++) {
    const option = argv[i]
    if (valueOptions.has(option)) { i++; continue }
    if (option !== '--profile' && !option.startsWith('--profile=')) continue
    const value = option === '--profile' ? argv[i + 1] : option.slice('--profile='.length)
    if (profile || !value || value.startsWith('--') || normalizeProfile(value) !== value)
      throw Error('Expected one valid --profile <name> (letters, digits, dot, underscore or hyphen).')
    profile = value
    argv.splice(i--, option === '--profile' ? 2 : 1)
  }
  const [name, ...args] = argv
  if (!name || ['help', '--help', '-h'].includes(name))
    return console.log(`whaleport ${pkg.version} — Delegate tasks to local DSH sessions

Usage: whaleport [--profile <name>] <command> [options]

Global:
  --profile <name>              Select desktop, web or another profile before or after the command.
                                Omit only when a single instance is running.

Discovery:
  permissions [SESSION]         List permission presets and optionally show the current preset
  workspaces                    List registered DSH project workspaces
  models [--provider ID]        List available models and reasoning efforts
  sessions [--cwd DIR | --workspace-id ID] [--query TEXT] [--limit N]
                                List recent top-level sessions without activating cold ones
  --workspace-id ID             Filter by exact DSH workspace ID (mutually exclusive with --cwd)
  --query TEXT                  Match session titles (case-insensitive substring)
  --limit N                     Return at most N sessions (1 to 100, default 20)

Tasks:
  dispatch --model provider/model [--effort ID] [--cwd DIR | --workspace-id ID] [--prompt TEXT]
           [--wait [--timeout-ms MS | --until-done]]
                                Start a new DSH session and send a task
  resume SESSION [--model provider/model [--effort ID]] [--steer] [--prompt TEXT]
                 [--wait [--timeout-ms MS | --until-done]]
                                Send a follow-up instruction to an idle session, or use --steer to inject into a running session
  configure SESSION [--permission PRESET] [--interaction-mode whaleport|desktop]
                    [--auto-handoff | --no-auto-handoff] [--model PROVIDER/MODEL] [--effort LEVEL]
                                Change permission, interaction routing, auto-handoff, model or effort at runtime
                                (--effort alone keeps the current model; the choice applies to the next step)
  stop SESSION [--agent CHILD_ID]
                                Cancel the active turn and active subagents, or only interrupt one subagent with --agent

Options for dispatch, resume and configure:
  --interaction-mode whaleport|desktop
                                Route interactions (dispatch defaults to whaleport)
  --auto-handoff | --no-auto-handoff
                                Hand an unclaimed interaction to the DSH interface after 60 seconds
                                (on by default for new sessions; resume and configure keep the old value)
  --permission PRESET           Apply a listed session preset (never custom; never exceed the caller session's own permission; confirm risk with the user when requiresConfirmation: true)

Options for dispatch:
  --cwd DIR                      Existing directory path matched against workspace main directories
                                 (dispatches directly only on a unique main-directory match; otherwise
                                 fails with ranked candidates to retry with --workspace-id)
  --workspace-id ID              Pick this exact workspace from workspaces instead; exclusive with --cwd

Options for dispatch and resume:
  --title TEXT                  Pin a session title (80 UTF-8 bytes including prefix)
  --client NAME                 Set the short name for client-based prefixes

Interactions:
  respond SESSION (--interaction-id ID | --call-id ID) ACTION
  --decision allow-once|reject|cancel
                                Decide a tool approval (never allow actions exceeding the caller session's own permission)
  --approve | --reject-plan [--feedback TEXT]
                                Approve or decline a plan or permission question (never approve a permission upgrade exceeding the caller session's own permission)
                                (--feedback for declined plans only)
  --selected LABEL              Select an option (repeat for multiple labels)
  --custom TEXT                 Supply a free-text answer
  --answers-json JSON           Provide an array of answers by question ID
  --cancel                      Cancel a blocking question
  --handoff-to-desktop          Transfer this interaction to the DSH interface once
  --stdin                       Merge a JSON object from stdin, overriding options
  Use --call-id only for continued questions. Check pendingDetails first.

Monitoring:
  status SESSION                Check session progress, pending interactions and runtime errors
  progress SESSION [--limit N] [--agent CHILD_ID] [--since-cursor N]
                                Read the latest step summaries (1 to 50, default 10) without claiming interactions;
                                the root also lists active subagents, --agent drills into one child,
                                --since-cursor returns only steps after an earlier cursor within the recent window
  wait SESSION [--timeout-ms MS | --until-done]
                                Wait until the session settles, needs input or reports a runtime error
  result SESSION                Read the latest status and final reply

Setup & MCP:
  install <component>           Install cli, whaleport-cli, whaleport-mcp, or whaleport-http
  mcp [--profile <name>]        Start the stdio MCP server
  --help | --version            Show help or version

Preferences:
  preferences                   Read WhalePort dispatch preferences, version, editability and profile
  preferences --set [--content TEXT] [--expected-version VER]
                                Save preferences via setPreferences (omit --content to read UTF-8 stdin;
                                rejects blank content; omit --expected-version when none are set yet)
  preferences --clear --expected-version VER
                                Clear preferences via setPreferences (requires explicit version)

Notes:
  - --cwd defaults to the current directory; --cwd and --workspace-id are mutually exclusive.
  - When several workspaces share a main directory or none uses the path as its main directory, dispatch
    fails without creating a session and lists matching workspaces; retry with --workspace-id.
  - Omit --prompt to read the task from stdin; add --wait to wait after sending.
  - --timeout-ms accepts 1 to 86400000 ms (default 30000); --until-done has no time limit.
  - Long waits are sent as slices of at most 240000 ms. HTTP and MCP keep a 30-minute limit per request.
  - Exit code 2 marks failed, unknown, timeout, input-required or a runtime error that needs attention.
  - After a timeout, run wait with the same session ID instead of resending.`)
  if (name === '--version') return console.log(pkg.version)
  if (name === 'mcp') {
    if (args.length) throw Error('Usage: whaleport mcp [--profile <name>]')
    return (await import('../src/mcp.cjs')).default.stdio((name, args, signal) => call(name, args, signal, 'mcp', profile))
  }
  if (name === 'install') {
    if (args.length !== 1 || !['cli', 'whaleport-cli', 'whaleport-mcp', 'whaleport-http'].includes(args[0]))
      throw Error('Usage: whaleport install cli|whaleport-cli|whaleport-mcp|whaleport-http')
    return console.log(JSON.stringify(install(args[0])))
  }
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      ...Object.fromEntries(
        ['cwd', 'workspace-id', 'provider', 'model', 'effort', 'prompt', 'permission', 'title', 'client', 'timeout-ms', 'query', 'limit']
          .map((k) => [k, { type: 'string' }]),
      ),
      ...Object.fromEntries(['agent', 'since-cursor'].map((k) => [k, { type: 'string' }])),
      wait: { type: 'boolean' },
      steer: { type: 'boolean' },
      'until-done': { type: 'boolean' },
      'auto-handoff': { type: 'boolean' },
      'no-auto-handoff': { type: 'boolean' },
      'interaction-mode': { type: 'string' },
      ...(name === 'preferences' && {
        set: { type: 'boolean' },
        clear: { type: 'boolean' },
        content: { type: 'string' },
        'expected-version': { type: 'string' },
      }),
      ...(name === 'respond' && {
        ...Object.fromEntries(['interaction-id', 'call-id', 'decision', 'feedback', 'custom', 'answers-json']
          .map(k => [k, { type: 'string' }])),
        ...Object.fromEntries(['approve', 'reject-plan', 'cancel', 'handoff-to-desktop', 'stdin']
          .map(k => [k, { type: 'boolean' }])),
        selected: { type: 'string', multiple: true },
      }),
    },
  })
  let { wait, 'timeout-ms': ms, 'until-done': untilDone, ...input } = values
  const send = ['dispatch', 'resume'].includes(name)
  const positional = { sessions: 0, stop: 1, configure: 1, progress: 1, preferences: 0 }[name]
  if (positionals.length > 1 || (wait && !send) || (ms !== undefined && !wait && name !== 'wait')
    || (positional !== undefined && positionals.length !== positional))
    throw Error('Invalid arguments. Run "whaleport --help" to see usage.')
  if (untilDone && ms !== undefined) throw Error('Choose --until-done or --timeout-ms.')
  if (untilDone && !wait && name !== 'wait') throw Error('--until-done requires wait, dispatch --wait or resume --wait.')
  if (positionals.length) input.sessionId = positionals[0]
  for (const key of ['interaction-mode', 'interaction-id', 'call-id', 'handoff-to-desktop', 'since-cursor', 'workspace-id']) {
    if (!Object.hasOwn(input, key)) continue
    input[key.replace(/-(.)/g, (_, c) => c.toUpperCase())] = input[key]
    delete input[key]
  }
  if (Object.hasOwn(input, 'agent')) {
    input.agentId = input.agent
    delete input.agent
  }
  if (input.steer && name !== 'resume') throw Error('--steer requires resume.')
  if (input.steer) input.mode = 'steer'
  delete input.steer
  if (input['auto-handoff'] && input['no-auto-handoff']) throw Error('Choose --auto-handoff or --no-auto-handoff.')
  if (input['auto-handoff'] || input['no-auto-handoff']) input.autoHandoff = !!input['auto-handoff']
  delete input['auto-handoff']
  delete input['no-auto-handoff']
  if (name === 'respond') {
    if (input['reject-plan']) {
      if (input.approve) throw Error('Choose --approve or --reject-plan.')
      input.approve = false
      delete input['reject-plan']
    }
    if (input['answers-json'] !== undefined) {
      input.answers = parseJSON(input['answers-json'], 'for --answers-json')
      delete input['answers-json']
    }
    if (input.stdin) {
      if (process.stdin.isTTY) throw Error('Pipe a JSON object on stdin when using --stdin.')
      delete input.stdin
      const body = parseJSON(await readStdin(), 'on stdin')
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error('Expected a JSON object.')
      if (positionals.length && Object.hasOwn(body, 'sessionId') && body.sessionId !== input.sessionId)
        throw Error('Conflicting sessionId.')
      input = { ...input, ...body }
    }
  }
  // dispatch: without --cwd or --workspace-id the current directory is used; --workspace-id alone never fills cwd;
  // a given --cwd is always resolved so that passing both is rejected by validation.
  if (name === 'dispatch') {
    if (input.cwd === undefined && input.workspaceId === undefined) input.cwd = resolve('.')
    else if (input.cwd !== undefined) input.cwd = resolve(input.cwd)
  }
  if (name === 'sessions' && input.cwd !== undefined) input.cwd = resolve(input.cwd)
  if (input.limit !== undefined) input.limit = Number(input.limit)
  if (input.sinceCursor !== undefined) input.sinceCursor = Number(input.sinceCursor)
  const timing = ms === undefined ? {} : { timeoutMs: Number(ms) }
  if (ms !== undefined && !(Number.isInteger(timing.timeoutMs) && timing.timeoutMs >= 1 && timing.timeoutMs <= 86400000))
    throw Error('--timeout-ms accepts 1 to 86400000 ms.')
  const long = untilDone ? { untilDone: true } : {}
  if (name === 'wait') Object.assign(input, timing, long)
  if (send && input.prompt === undefined) {
    if (process.stdin.isTTY) throw Error('Provide --prompt or pipe the task on stdin.')
    input.prompt = await readStdin()
  }
  let opName = name
  if (name === 'preferences') {
    const { set, clear, content, 'expected-version': expectedVersionFlag } = input
    if (set && clear) throw Error('Choose --set or --clear.')
    if (!set && !clear) {
      if (content !== undefined || expectedVersionFlag !== undefined)
        throw Error('Use --set or --clear with --content or --expected-version.')
      input = {}
    } else if (clear) {
      if (content !== undefined) throw Error('Cannot use --content with --clear.')
      if (!expectedVersionFlag) throw Error('--clear requires --expected-version.')
      opName = 'setPreferences'
      input = { content: '', expectedVersion: expectedVersionFlag }
    } else {
      let text = content
      if (text === undefined) {
        if (process.stdin.isTTY) throw Error('Provide --content or pipe the preferences on stdin.')
        text = await readStdin()
      }
      if (!text.trim()) throw Error('Preferences content cannot be empty with --set. Use --clear to remove preferences.')
      const expectedVersion = expectedVersionFlag === undefined || expectedVersionFlag === '' ? null : expectedVersionFlag
      opName = 'setPreferences'
      input = { content: text, expectedVersion }
    }
  }
  let resolvedProfile = profile
  const invoke = (tool, args) => call(tool, args, undefined, 'cli', resolvedProfile, (selected) => {
    resolvedProfile = selected
  })
  let result = await invoke(opName, input)
  if (wait) {
    console.error(JSON.stringify(result))
    result = await invoke('wait', { sessionId: result.sessionId, ...timing, ...long })
  }
  console.log(JSON.stringify(result))
  if (['failed', 'unknown', 'timeout', 'input-required'].includes(result.status) || result.runtimeErrors?.length > 0)
    process.exitCode = 2
}
main(process.argv.slice(2)).catch((e) => {
  console.error('whaleport: ' + e.message)
  if (Array.isArray(e.workspaces)) console.error(JSON.stringify(e.workspaces))
  process.exitCode = 1
})
