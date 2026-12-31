import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import {
  connectionPath, normalizeProfile, home, install, links,
  preferencesDefaults, preferencesPath, preferencesSettings,
  readConnection, readPreferences, refreshShim, replaceFile,
  runtimeNode, titleDefaults, titleSettings, uninstall, validPort, writePreferences,
} from './local.js'
export { replaceFile } from './local.js'
import { operations } from './core.js'
import { tools, validate } from './tools.js'
import mcp from './mcp.cjs'

const loopback = '127.0.0.1'
const knownOperations = new Set(tools.map((t) => t.name))
const secret = () => randomBytes(32).toString('hex')
function authorized(req, token) {
  const supplied = Buffer.from(req.headers.authorization ?? '')
  const expected = Buffer.from('Bearer ' + token)
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}
function saveConnection(connection, conf) {
  mkdirSync(dirname(connection), { recursive: true, mode: 0o700 })
  const tmp = connection + '.' + randomBytes(6).toString('hex')
  writeFileSync(tmp, JSON.stringify(conf), { flag: 'wx', mode: 0o600 })
  replaceFile(tmp, connection)
}
async function listen(server, port) {
  server.listen(port, loopback)
  await once(server, 'listening')
}
function closeServer(server) {
  return new Promise((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections()
  })
}
function json(res, code, value, extra = {}) {
  if (res.destroyed || res.headersSent) return
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra })
  res.end(JSON.stringify(value))
}
function drain(req, limit = 4 * 1024 * 1024, timeoutMs = 1000) {
  if (!req || req.complete || typeof req.on !== 'function') return Promise.resolve(true)
  return new Promise((resolve) => {
    let seen = 0
    let finished = false
    const done = (ended) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      req.off('data', onData)
      req.off('end', onEnd)
      req.off('close', onAbort)
      req.off('error', onAbort)
      resolve(ended)
    }
    const onEnd = () => done(true)
    const onAbort = () => done(false)
    const onData = (chunk) => {
      seen += chunk.length
      if (seen >= limit) done(false)
    }
    const timer = setTimeout(onAbort, timeoutMs)
    timer.unref?.()
    req.on('data', onData)
    req.once('end', onEnd)
    req.once('close', onAbort)
    req.once('error', onAbort)
    req.resume?.()
  })
}
async function read(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    const drained = await drain(req)
    const err = Error('Expected application/json.')
    if (!drained) err.close = true
    throw err
  }
  const chunks = []
  let size = 0
  let big = false
  const stream = typeof req.iterator === 'function' ? req.iterator({ destroyOnReturn: false }) : req
  for await (const chunk of stream) {
    size += chunk.length
    if (size > 1024 * 1024) {
      big = true
      break
    }
    chunks.push(chunk)
  }
  if (big) {
    await drain(req)
    const err = Error('The request exceeds 1 MiB.')
    err.close = true
    throw err
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw Error('Invalid JSON.')
  }
}

export function service(api, logger = console, options = {}) {
  const profile = normalizeProfile(options.profile)
  const connection = connectionPath(profile)
  const defaultPort = profile === 'desktop' ? 17431 : profile === 'web' ? 17432 : 0
  const save = config => saveConnection(connection, { ...config, profile, pid: process.pid })
  let nodePath = null
  try {
    nodePath = runtimeNode()
    if (nodePath) refreshShim(nodePath)
  } catch (e) {
    logger.warn('WhalePort: ' + e.message)
  }
  let conf,
    listener,
    error = null,
    broken = false,
    previousPort,
    closed = false
  try {
    conf = readConnection(connection)
  } catch (e) {
    const missing = e.code === 'ENOENT'
    conf = { ...titleDefaults, ...preferencesDefaults, port: defaultPort, enabled: missing, token: secret() }
    if (!missing) {
      broken = true
      error = 'Cannot read the connection settings. Start the service to rebuild them, then update client tokens.'
    }
  }
  const readPreferencesState = () => {
    try {
      const { content, version } = readPreferences(options.preferencesFile)
      return { content, version, error: null }
    } catch (e) {
      return { content: '', version: null, error: e.message }
    }
  }
  function stop() {
    if (!closed) api.releaseInteractions?.()
    const old = listener
    listener = undefined
    if (old) return closeServer(old)
  }
  async function serve(req, res) {
    const abort = new AbortController()
    res.once('close', () => abort.abort())
    const header = req.headers['x-whaleport-source']
    const source = req.url === '/mcp' ? 'mcp' : ['cli', 'mcp'].includes(header) ? header : 'http'
    const call = (name, args, signal) =>
      api[name](args, signal ? AbortSignal.any([signal, abort.signal]) : abort.signal, {
        source,
        profile,
        ...titleSettings(conf),
        isPreferencesWritable: () => preferencesSettings(conf).preferencesWritable,
        ...(options.preferencesFile !== undefined ? { preferencesFile: options.preferencesFile } : {}),
      })
    try {
      if (req.headers.host !== loopback + ':' + conf.port || req.headers.origin) {
        return json(res, 403, { error: 'Only local non-browser requests are supported.' }, (await drain(req)) ? {} : { Connection: 'close' })
      }
      if (!authorized(req, conf.token)) {
        return json(res, 401, { error: 'Invalid token.' }, (await drain(req)) ? {} : { Connection: 'close' })
      }
      if (req.method !== 'POST') {
        return json(res, 405, { error: 'Expected POST.' }, (await drain(req)) ? {} : { Connection: 'close' })
      }
      let name
      if (req.url !== '/mcp') {
        name = /^\/v1\/([a-zA-Z]+)$/.exec(req.url)?.[1]
        if (!name || !knownOperations.has(name)) {
          return json(res, 404, { error: 'Unknown operation.' }, (await drain(req)) ? {} : { Connection: 'close' })
        }
      }
      const body = await read(req)
      if (!authorized(req, conf.token) || abort.signal.aborted)
        return json(res, 401, { error: 'Token expired.' })
      if (req.url === '/mcp') return await mcp.http(req, res, body, call)
      validate(name, body)
      json(res, 200, await call(name, body))
    } catch (e) {
      json(res, 400, { error: e.message, ...(Array.isArray(e.workspaces) ? { workspaces: e.workspaces } : {}) }, e.close ? { Connection: 'close' } : {})
    }
  }
  async function start(port, initializing) {
    if (listener?.listening && conf.port === port) {
      previousPort = undefined
      return
    }
    const next = createServer(serve)
    let fallbackFrom
    try {
      await listen(next, port)
    } catch (e) {
      if (!initializing) throw e
      if (closed) return
      if (e.code !== 'EADDRINUSE') {
        error = e.message
        save({ ...conf, active: false })
        return
      }
      fallbackFrom = port
      await listen(next, 0)
    }
    if (closed) {
      await closeServer(next)
      return
    }
    const nextConf = { ...conf, enabled: true, port: next.address().port }
    try {
      save({ ...nextConf, active: true })
    } catch (e) {
      await closeServer(next)
      throw e
    }
    const old = listener
    listener = next
    conf = nextConf
    broken = false
    error = null
    previousPort = fallbackFrom
    if (old) await closeServer(old)
  }
  async function configure(input, initializing = false) {
    const { action, port, id } = input
    let pathWarning
    if (closed) throw Error('The service has been unloaded.')
    if (action === 'random') {
      const probe = createServer()
      await listen(probe, 0)
      const port = probe.address().port
      await closeServer(probe)
      return { port, ...titleSettings(conf) }
    }
    if (action === 'start') {
      if (!validPort(port) && !(initializing && port === 0)) throw Error('Enter a whole number from 1 to 65535.')
      await start(port, initializing)
    } else if (action === 'stop') {
      await stop()
      if (closed) throw Error('The service has been unloaded.')
      conf.enabled = false
      error = null
      previousPort = undefined
    } else if (action === 'rotate') {
      conf.token = secret()
      if (!conf.enabled) error = null
    } else if (action === 'titlePrefix') {
      if (broken) throw Error(error)
      const next = { ...conf, ...titleSettings(input) }
      save({ ...next, active: !!listener?.listening })
      conf = next
    } else if (action === 'preferencesWritable') {
      if (broken) throw Error(error)
      const next = { ...conf, ...preferencesSettings(input) }
      save({ ...next, active: !!listener?.listening })
      conf = next
    } else if (action === 'savePreferences') {
      await writePreferences({
        content: input.content,
        expectedVersion: input.expectedVersion,
        ...(options.preferencesFile !== undefined ? { file: options.preferencesFile } : {}),
      })
    } else if (action === 'token') {
      if (broken) throw Error('Cannot read the connection settings. Start the service to rebuild them, then update client tokens.')
    } else if (action === 'install') {
      pathWarning = install(id, nodePath)?.pathWarning
    } else if (action === 'uninstall') {
      pathWarning = uninstall(id)?.pathWarning
    } else if (action !== 'status') throw Error('Unknown settings action.')
    if (pathWarning) logger.warn('WhalePort: ' + pathWarning)
    if (closed) return
    const url = listener?.listening ? 'http://' + loopback + ':' + conf.port : null
    if (['stop', 'rotate'].includes(action)) {
      try {
        save({ ...conf, active: !!url })
        broken = false
      } catch (e) {
        stop()
        throw e
      }
    }
    return {
      ...titleSettings(conf),
      ...preferencesSettings(conf),
      preferencesPath: options.preferencesFile ?? preferencesPath,
      preferences: readPreferencesState(),
      enabled: conf.enabled,
      port: conf.port,
      url,
      error,
      ...(previousPort === undefined ? {} : { previousPort }),
      ...(pathWarning ? { pathWarning } : {}),
      nodePath,
      links: links(),
      home,
      profile,
      connection,
      ...(action === 'token' ? { token: conf.token } : {}),
    }
  }
  const ready = configure({ action: error ? 'status' : conf.enabled ? 'start' : 'stop', port: conf.port }, true)
  let last = ready.catch(() => {})
  function update(input) {
    const next = last.then(() => configure(input))
    last = next.catch(() => {})
    return next
  }
  return {
    update,
    ready,
    dispose() {
      closed = true
      api.dispose?.()
      if (listener?.listening) {
        stop()
        try {
          save({ ...conf, active: false })
        } catch (e) {
          logger.warn('WhalePort: ' + e.message)
        }
      } else stop()
    },
  }
}

export const inject = [
  'webServer',
  'sessionController',
  'workspaceRegistry',
  'llm',
  'jobs',
  'subagents',
  'typertGateway',
  'agents',
  'sessionQuery',
]
function localOwner(req, peer) {
  const { origin, host } = req.headers
  return peer?.principal?.kind === 'owner' &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
    (origin === undefined || (host && (origin === 'http://' + host || origin === 'https://' + host)))
}

export function apply(ctx) {
  const entry = service(operations(ctx), ctx.logger, { profile: ctx.get?.('profileContext')?.name })
  ctx.effect(() => () => entry.dispose())
  entry.ready.catch((e) => ctx.logger.warn('WhalePort: ' + e.message))
  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: '/api/whaleport/banner',
      handler(req, res, peer) {
        if (!localOwner(req, peer)) return json(res, 403, { error: 'Forbidden.' })
        if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed.' })
        let banner
        try {
          banner = readFileSync(resolve(import.meta.dirname, '../assets/whaleport.webp'))
        } catch {
          return json(res, 404, { error: 'Banner not found.' })
        }
        res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=3600' })
        res.end(banner)
      },
    }),
  )
  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: '/api/whaleport/settings',
      async handler(req, res, peer) {
        if (!localOwner(req, peer) || req.method !== 'POST')
          return json(res, 403, { error: 'Only the local settings page can access these settings.' })
        try {
          json(res, 200, await entry.update(await read(req)))
        } catch (e) {
          json(res, 400, {
            error: e.message,
            ...(e.code === 'EADDRINUSE' ? { code: e.code } : {}),
          })
        }
      },
    }),
  )
}
