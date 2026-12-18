import { homedir } from 'node:os'
import { join, dirname, resolve, isAbsolute, sep, win32, posix } from 'node:path'
import { readFileSync, readdirSync, mkdirSync, lstatSync, chmodSync, writeFileSync, symlinkSync, realpathSync, statSync, unlinkSync } from 'node:fs'
export const home = homedir()
const directory = join(home, '.dsh', 'whaleport')
export function normalizeProfile(name) {
  const profile = typeof name === 'string' ? name.replace(/[^a-zA-Z0-9._-]/g, '') : ''
  return !profile || profile === '.' || profile === '..' ? 'desktop' : profile
}
export function connectionPath(profile) {
  const name = normalizeProfile(profile)
  return join(directory, name === 'desktop' ? 'connection.json' : 'connection.' + name + '.json')
}
export const connection = connectionPath()
export const validPort = (p) => Number.isInteger(p) && p >= 1 && p <= 65535
export const titleOrder = ['whaleport', 'client', 'tool']
export const titleDefaults = { titlePrefixEnabled: true, titlePrefixParts: ['whaleport'] }
export function titleSettings(input = {}) {
  const { titlePrefixEnabled } = { ...titleDefaults, ...input }
  const legacy = Object.hasOwn(input, 'titlePrefixMode')
  const parts = Object.hasOwn(input, 'titlePrefixParts') ? input.titlePrefixParts
    : legacy ? [input.titlePrefixMode] : titleDefaults.titlePrefixParts
  if (typeof titlePrefixEnabled !== 'boolean' || (legacy && !titleOrder.includes(input.titlePrefixMode)) ||
      !Array.isArray(parts) || !parts.length || !parts.every(part => titleOrder.includes(part)))
    throw Error('Invalid title prefix settings.')
  return { titlePrefixEnabled, titlePrefixParts: titleOrder.filter(part => parts.includes(part)) }
}
export function readConnection(file = connection) {
  const config = JSON.parse(readFileSync(file, 'utf8'))
  const { port, token, enabled, active } = config ?? {}
  if (!validPort(port) || typeof enabled !== 'boolean' || typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token))
    throw Error('Invalid WhalePort settings.')
  return {
    port, token, enabled, active: active === true, ...titleSettings(config),
    ...(config.pid !== undefined && { pid: config.pid }),
    ...(config.profile !== undefined && { profile: normalizeProfile(config.profile) }),
  }
}

function isProcessAlive(pid) {
  if (pid === undefined) return true
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}

export function resolveConnection(profile) {
  let files
  try {
    files = readdirSync(directory)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    files = []
  }
  const live = []
  for (const file of files) {
    const match = /^connection(?:\.([a-zA-Z0-9._-]+))?\.json$/.exec(file)
    if (!match) continue
    const name = normalizeProfile(match[1])
    if (connectionPath(name) !== join(directory, file) || (profile && profile !== name)) continue
    let config
    try {
      config = readConnection(join(directory, file))
    } catch {
      continue
    }
    if (config.profile && config.profile !== name) continue
    if (config.enabled && config.active && isProcessAlive(config.pid)) live.push({ ...config, profile: name })
  }
  if (live.length === 1) return live[0]
  if (profile) throw Error('WhalePort profile "' + profile + '" is not running.')
  if (!live.length) throw Error('WhalePort service is stopped. Start it in WhalePort settings.')
  const names = live.map(config => config.profile).sort().join(', ')
  throw Error('Multiple WhalePort instances are running (' + names + '). Specify --profile <name>.')
}
const root = resolve(import.meta.dirname, '..')
export const executable = join(root, 'bin', 'whaleport.mjs')
export function resolveComponentPaths(root, home, platform) {
  const windows = platform === 'win32'
  const { join } = windows ? win32 : posix
  return {
    cli: [
      join(root, 'bin', 'whaleport.mjs'),
      join(home, '.local', 'bin', windows ? 'whaleport.cmd' : 'whaleport'),
    ],
    ...Object.fromEntries(
      ['whaleport-cli', 'whaleport-mcp', 'whaleport-http'].map((name) => [
        name,
        [join(root, 'skills', name), join(home, '.agents', 'skills', name)],
      ]),
    ),
  }
}
const components = resolveComponentPaths(root, home, process.platform)
const windows = process.platform === 'win32'
const nodeRelative = join('dependencies', 'node', 'bin', windows ? 'node.exe' : 'node')

function isFile(path) {
  return typeof path === 'string' && isAbsolute(path) && statSync(path, { throwIfNoEntry: false })?.isFile()
}

export function runtimeNode(env = process.env, versions = process.versions, execPath = process.execPath) {
  const root = env.DSH_PRIMARY_RUNTIME
  if (root && isAbsolute(root)) {
    const path = join(root, nodeRelative)
    if (isFile(path)) return path
  }
  if (!isFile(execPath)) return null
  if (!versions?.electron) return execPath
  for (const candidate of [
    resolve(dirname(execPath), '..', 'Resources', 'runtime', 'primary-runtime', nodeRelative),
    resolve(dirname(execPath), 'resources', 'runtime', 'primary-runtime', nodeRelative),
  ]) {
    if (isFile(candidate)) return candidate
  }
  return null
}

export function renderShim(node, entry, platform = process.platform) {
  if (platform === 'win32') {
    const quote = path => '"' + path.replaceAll('%', '%%') + '"'
    return '@echo off\r\nrem whaleport-managed\r\n' + quote(node) + ' ' + quote(entry) + ' %*\r\n'
  }
  const quote = path => '"' + path.replace(/["$`\\]/g, '\\$&') + '"'
  return '#!/bin/sh\n# whaleport-managed\nexec ' + quote(node) + ' ' + quote(entry) + ' "$@"\n'
}

function linkState(id, source, target) {
  try {
    const stat = lstatSync(target, { throwIfNoEntry: false })
    if (!stat) return 'missing'
    if (id === 'cli') {
      return stat.isFile() && /^(?:#|rem) whaleport-managed$/m.test(readFileSync(target, 'utf8'))
        ? 'linked' : 'conflict'
    }
    if (!stat.isSymbolicLink()) return 'conflict'
    const path = realpathSync(target)
    if (path === realpathSync(source)) return 'linked'
    if (!path.endsWith(sep + join('skills', id)) || !isFile(join(path, 'SKILL.md'))) return 'conflict'
    const manifest = resolve(path, '..', '..', 'package.json')
    return isFile(manifest) && JSON.parse(readFileSync(manifest, 'utf8'))?.name === '@yulaiz/dsh-whaleport'
      ? 'linked' : 'conflict'
  } catch {
    return 'conflict'
  }
}
export function links() {
  return Object.entries(components).map(([id, [source, target]]) => ({
    id, source, target, state: linkState(id, source, target),
  }))
}
function checkedLink(id) {
  const link = links().find((l) => l.id === id)
  if (!link) throw Error('Unknown component.')
  if (link.state === 'conflict') throw Error('The target already exists or cannot be checked. Inspect ' + link.target)
  return link
}
function writeShim(link, node) {
  if (!isFile(node)) throw Error('Cannot find the DSH Node.js runtime.')
  const text = renderShim(node, link.source)
  if (link.state === 'linked' && readFileSync(link.target, 'utf8') === text) return
  mkdirSync(dirname(link.target), { recursive: true })
  writeFileSync(link.target, text, { mode: 0o755 })
  if (!windows) chmodSync(link.target, 0o755)
}
export function refreshShim(node) {
  const cli = links().find(link => link.id === 'cli')
  if (cli.state !== 'linked') return
  const text = readFileSync(cli.target, 'utf8')
  const match = windows
    ? /^"([^"]+)" "([^"]+)" %\*/m.exec(text)
    : /^exec "((?:\\.|[^"\\])*)" "((?:\\.|[^"\\])*)" /m.exec(text)
  if (!match) return writeShim(cli, node)
  const decode = value => windows ? value.replaceAll('%%', '%') : value.replace(/\\(.)/g, '$1')
  const [currentNode, entry] = [decode(match[1]), decode(match[2])]
  if (isFile(currentNode) && isFile(entry)) return
  writeShim(cli, node)
}
export function install(id, node = runtimeNode()) {
  const link = checkedLink(id)
  if (id === 'cli') writeShim(link, node)
  else if (link.state === 'missing') {
    statSync(link.source)
    mkdirSync(dirname(link.target), { recursive: true })
    symlinkSync(link.source, link.target, windows ? 'junction' : 'dir')
  }
  return links().find((l) => l.id === id)
}

export function uninstall(id) {
  const link = checkedLink(id)
  if (link.state === 'linked') unlinkSync(link.target)
}
