import { spawnSync } from 'node:child_process'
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

const SHIM_VERSION = 1

export function renderShim(node, entry, platform = process.platform) {
  const version = 'whaleport-shim-version: ' + SHIM_VERSION
  if (platform === 'win32') {
    const header = ['@echo off', 'rem whaleport-managed', 'rem ' + version]
    const quote = path => '"' + path.replaceAll('%', '%%') + '"'
    const cmd = quote(node) + ' ' + quote(entry) + ' %*'
    if (!/[^\x00-\x7f]/.test(node) && !/[^\x00-\x7f]/.test(entry))
      return [...header, cmd, ''].join('\r\n')
    return [
      ...header,
      'setlocal',
      'set "_wp_chcp=chcp.com"',
      'if defined SystemRoot set "_wp_chcp=%SystemRoot%\\System32\\chcp.com"',
      'for /f "tokens=2 delims=:" %%a in (\'"%_wp_chcp%" ^<nul 2^>nul\') do for /f "tokens=1 delims=. " %%b in ("%%a") do set "_wp_cp=%%b"',
      'if not "%_wp_cp%"=="65001" "%_wp_chcp%" 65001 <nul >nul 2>nul',
      cmd,
      'set "_wp_ec=%errorlevel%"',
      'if defined _wp_cp if not "%_wp_cp%"=="65001" "%_wp_chcp%" %_wp_cp% <nul >nul 2>nul',
      'endlocal & exit /b %_wp_ec%',
      '',
    ].join('\r\n')
  }
  const quote = path => '"' + path.replace(/["$`\\]/g, '\\$&') + '"'
  return '#!/bin/sh\n# whaleport-managed\n# ' + version + '\nexec ' + quote(node) + ' ' + quote(entry) + ' "$@"\n'
}

function normalizeWindowsPathEntry(value, userProfile = '') {
  let item = String(value ?? '').trim()
  if (item.length >= 2 && item.startsWith('"') && item.endsWith('"')) item = item.slice(1, -1).trim()
  if (userProfile) item = item.replace(/%userprofile%/gi, userProfile)
  item = item.replaceAll('/', '\\')
  if (item.length > 3 && !/^[a-zA-Z]:\\$/.test(item)) item = item.replace(/\\+$/, '')
  return item.toLowerCase()
}

export function editWindowsUserPath(raw, entry, action, userProfile = '') {
  const source = typeof raw === 'string' ? raw : ''
  const target = normalizeWindowsPathEntry(entry, userProfile)
  const items = source.split(';').map(item => item.trim()).filter(Boolean)
  if (action === 'add') {
    if (!target || items.some(item => normalizeWindowsPathEntry(item, userProfile) === target))
      return { changed: false, value: source }
    return { changed: true, value: [...items, entry].join(';') }
  }
  if (action === 'remove') {
    const remaining = items.filter(item => normalizeWindowsPathEntry(item, userProfile) !== target)
    if (remaining.length === items.length) return { changed: false, value: source }
    return { changed: true, value: remaining.join(';') }
  }
  throw Error('Unknown PATH action.')
}

function windowsPowerShell() {
  const full = win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return isFile(full) ? full : 'powershell.exe'
}

function runPowerShell(script, env) {
  const result = spawnSync(
    windowsPowerShell(),
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { env: { ...process.env, ...env }, encoding: 'utf8', timeout: 10000, windowsHide: true },
  )
  if (result.error) throw result.error
  if (result.status !== 0) throw Error((result.stderr || result.stdout || 'PowerShell exited with status ' + result.status).trim())
  return result.stdout
}

function syncWindowsUserPath(action, target) {
  if (!windows || process.env.WHALEPORT_NO_PATH_SYNC === '1') return { changed: false }
  const dir = win32.dirname(target)
  const defaultDir = win32.join(home, '.local', 'bin')
  const entry = normalizeWindowsPathEntry(dir, home) === normalizeWindowsPathEntry(defaultDir, home)
    ? '%USERPROFILE%\\.local\\bin'
    : dir
  if (action === 'remove') {
    let entries
    try {
      entries = readdirSync(dir)
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
      entries = []
    }
    if (entries.length > 0) return { changed: false, kept: true }
  }
  const readScript = [
    '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
    '$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Environment", $false)',
    'if ($key) { try { $val = $key.GetValue("Path", "", [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) } finally { $key.Close() } } else { $val = "" }',
    '[Console]::Write([string]$val)',
  ].join('; ')
  const raw = runPowerShell(readScript)
  const updated = editWindowsUserPath(raw, entry, action, home)
  if (!updated.changed) return { changed: false }
  const writeScript = [
    '$ErrorActionPreference = "Stop"',
    '$key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Environment")',
    'try { $key.SetValue("Path", [string]$env:WHALEPORT_NEW_PATH, [Microsoft.Win32.RegistryValueKind]::ExpandString) } finally { $key.Close() }',
    'Add-Type -TypeDefinition "using System; using System.Runtime.InteropServices; public static class WpEnv { [DllImport(""user32.dll"", SetLastError = true, CharSet = CharSet.Unicode)] public static extern IntPtr SendMessageTimeoutW(IntPtr hWnd, uint msg, UIntPtr wParam, string lParam, uint flags, uint timeout, out UIntPtr result); }"',
    '$res = [UIntPtr]::Zero',
    '[void][WpEnv]::SendMessageTimeoutW([IntPtr]0xffff, 0x001A, [UIntPtr]::Zero, "Environment", 2, 5000, [ref]$res)',
  ].join('; ')
  runPowerShell(writeScript, { WHALEPORT_NEW_PATH: updated.value })
  return { changed: true }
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
  if (!isFile(currentNode) || !isFile(entry)) return writeShim(cli, node)
  const version = Number(/^(?:rem|#) whaleport-shim-version: (\d+)$/m.exec(text)?.[1] ?? 0)
  if (version < SHIM_VERSION) writeShim({ ...cli, source: entry }, currentNode)
}
export function install(id, node = runtimeNode()) {
  const link = checkedLink(id)
  let pathWarning
  if (id === 'cli') {
    writeShim(link, node)
    try {
      syncWindowsUserPath('add', link.target)
    } catch (e) {
      pathWarning = 'Failed to update user PATH: ' + e.message
    }
  } else if (link.state === 'missing') {
    statSync(link.source)
    mkdirSync(dirname(link.target), { recursive: true })
    symlinkSync(link.source, link.target, windows ? 'junction' : 'dir')
  }
  const result = links().find((l) => l.id === id)
  return pathWarning ? { ...result, pathWarning } : result
}

export function uninstall(id) {
  const link = checkedLink(id)
  let pathWarning
  if (link.state === 'linked') {
    unlinkSync(link.target)
    if (id === 'cli') {
      try {
        syncWindowsUserPath('remove', link.target)
      } catch (e) {
        pathWarning = 'Failed to update user PATH: ' + e.message
      }
    }
  }
  return pathWarning ? { pathWarning } : undefined
}
