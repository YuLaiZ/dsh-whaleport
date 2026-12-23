import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { resolveConnection, normalizeProfile, install } from '../src/local.js'
import { validate } from '../src/tools.js'
import pkg from '../package.json' with { type: 'json' }

function parseJSON(value, source) {
  try {
    return JSON.parse(value)
  } catch {
    throw Error('Invalid JSON ' + source + '.')
  }
}

async function call(name, args, signal, source = 'cli', profile, onProfile) {
  validate(name, args)
  const { port, token, profile: selected } = resolveConnection(profile)
  onProfile?.(selected)
  if (name !== 'wait') return request(args, 30000)

  // Keep each HTTP wait below Undici's response header timeout.
  let remaining = args.timeoutMs ?? 30000
  const deadline = Date.now() + remaining
  while (true) {
    signal?.throwIfAborted()
    const slice = Math.min(remaining, 240000)
    const result = await request({ ...args, timeoutMs: slice }, slice)
    if (result.status !== 'timeout') return result
    signal?.throwIfAborted()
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
    if (!response.ok) throw Error(result.error ?? 'Connection failed')
    return result
  }
}
async function main(argv) {
  let profile
  const valueOptions = new Set([
    '--cwd', '--provider', '--model', '--effort', '--effort-mode', '--fallback-effort', '--prompt', '--permission', '--title', '--client', '--timeout-ms',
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

Tasks:
  dispatch --model provider/model [--effort ID] [--cwd DIR] [--prompt TEXT] [--wait [--timeout-ms MS]]
                                Start a new DSH session and send a task
  resume SESSION [--model provider/model [--effort ID]] [--prompt TEXT] [--wait [--timeout-ms MS]]
                                Send a follow-up instruction to an existing session

Options for dispatch and resume:
  --effort-mode fixed|adaptive  Keep effort fixed (default) or adapt per step (high for planning
                                and error recovery, lower during execution and meltdowns)
  --fallback-effort ID          Lower effort ID for adaptive execution/cooldown (with adaptive)
  --interaction-mode whaleport|desktop
                                Route interactions (dispatch defaults to whaleport)
  --permission PRESET           Apply a listed session preset (never custom)
  --title TEXT                  Pin a session title (80 UTF-8 bytes including prefix)
  --client NAME                 Set the short name for client-based prefixes

Interactions:
  respond SESSION (--interaction-id ID | --call-id ID) ACTION
  --decision allow-once|reject|cancel
                                Decide a tool approval
  --approve | --reject-plan [--feedback TEXT]
                                Approve or decline a plan or permission question
                                (--feedback for declined plans only)
  --selected LABEL              Select an option (repeat for multiple labels)
  --custom TEXT                 Supply a free-text answer
  --answers-json JSON           Provide an array of answers by question ID
  --cancel                      Cancel a blocking question
  --handoff-to-desktop          Transfer this interaction to the DSH interface once
  --stdin                       Merge a JSON object from stdin, overriding options
  Use --call-id only for continued questions. Check pendingDetails first.

Monitoring:
  status SESSION                Check session progress and pending interactions
  wait SESSION [--timeout-ms 30000]
                                Wait until the session settles or needs input
  result SESSION                Read the latest status and final reply

Setup & MCP:
  install <component>           Install cli, whaleport-cli, whaleport-mcp, or whaleport-http
  mcp [--profile <name>]        Start the stdio MCP server
  --help | --version            Show help or version

Notes:
  - --cwd defaults to the current directory (must be a registered workspace root).
  - Omit --prompt to read the task from stdin; add --wait to wait after sending.
  - --timeout-ms accepts 1 to 1800000 ms (default 30000).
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
        ['cwd', 'provider', 'model', 'effort', 'effort-mode', 'fallback-effort', 'prompt', 'permission', 'title', 'client', 'timeout-ms'].map((k) => [k, { type: 'string' }]),
      ),
      wait: { type: 'boolean' },
      'interaction-mode': { type: 'string' },
      ...(name === 'respond' && {
        ...Object.fromEntries(['interaction-id', 'call-id', 'decision', 'feedback', 'custom', 'answers-json']
          .map(k => [k, { type: 'string' }])),
        ...Object.fromEntries(['approve', 'reject-plan', 'cancel', 'handoff-to-desktop', 'stdin']
          .map(k => [k, { type: 'boolean' }])),
        selected: { type: 'string', multiple: true },
      }),
    },
  })
  let { wait, 'timeout-ms': ms, ...input } = values
  const send = ['dispatch', 'resume'].includes(name)
  if (positionals.length > 1 || (wait && !send) || (ms !== undefined && !wait && name !== 'wait'))
    throw Error('Invalid arguments. Run "whaleport --help" to see usage.')
  if (positionals.length) input.sessionId = positionals[0]
  for (const key of ['effort-mode', 'fallback-effort', 'interaction-mode', 'interaction-id', 'call-id', 'handoff-to-desktop']) {
    if (!Object.hasOwn(input, key)) continue
    input[key.replace(/-(.)/g, (_, c) => c.toUpperCase())] = input[key]
    delete input[key]
  }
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
      const body = parseJSON(readFileSync(0, 'utf8'), 'on stdin')
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error('Expected a JSON object.')
      if (positionals.length && Object.hasOwn(body, 'sessionId') && body.sessionId !== input.sessionId)
        throw Error('Conflicting sessionId.')
      input = { ...input, ...body }
    }
  }
  if (name === 'dispatch') input.cwd = resolve(input.cwd ?? '.')
  const timing = ms === undefined ? {} : { timeoutMs: Number(ms) }
  if (wait || name === 'wait') validate('wait', { sessionId: 'check', ...timing })
  if (name === 'wait') Object.assign(input, timing)
  if (send && input.prompt === undefined) {
    if (process.stdin.isTTY) throw Error('Provide --prompt or pipe the task on stdin.')
    input.prompt = readFileSync(0, 'utf8')
  }
  let resolvedProfile = profile
  const invoke = (tool, args) => call(tool, args, undefined, 'cli', resolvedProfile, (selected) => {
    resolvedProfile = selected
  })
  let result = await invoke(name, input)
  if (wait) {
    console.error(JSON.stringify(result))
    result = await invoke('wait', { sessionId: result.sessionId, ...timing })
  }
  console.log(JSON.stringify(result))
  if (['failed', 'unknown', 'timeout', 'input-required'].includes(result.status)) process.exitCode = 2
}
main(process.argv.slice(2)).catch((e) => {
  console.error('whaleport: ' + e.message)
  process.exitCode = 1
})
