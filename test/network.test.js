import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, renameSync, mkdirSync, mkdtempSync, writeFileSync, statSync, rmSync, symlinkSync, readFileSync, readlinkSync, lstatSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { createServer as createHttpServer, request as httpRequest } from 'node:http'
import { once } from 'node:events'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { environmentHost, host, task, titleHost } from './host.js'


const home = mkdtempSync(join(tmpdir(), 'whale port-'))
const windows = process.platform === 'win32'
const homeVariable = windows ? 'USERPROFILE' : 'HOME'
process.env[homeVariable] = home
process.env.WHALEPORT_NO_PATH_SYNC = '1'
const runtime = join(home, 'DSH 内置')
const nodePath = join(runtime, 'dependencies', 'node', 'bin', windows ? 'node.exe' : 'node')
mkdirSync(join(runtime, 'dependencies', 'node', 'bin'), { recursive: true })
writeFileSync(nodePath, '', { mode: 0o755 })
process.env.DSH_PRIMARY_RUNTIME = runtime
const { operations } = await import('../src/core.js')
const { service } = await import('../src/index.js')
const { connection, readConnection, install, links, executable } = await import('../src/local.js')
assert.equal(connection, join(home, '.dsh', 'whaleport', 'connection.json'))
const read = () => JSON.parse(readFileSync(connection))
async function reserve() {
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  return socket
}
async function cli(args, stdin = '', expectedCode = 0) {
  const cp = spawn(process.execPath, [executable, ...args])
  let out = '',
    err = ''
  cp.stdout.on('data', (b) => (out += b))
  cp.stderr.on('data', (b) => (err += b))
  cp.stdin.on('error', () => {})
  cp.stdin.end(stdin)
  const [code] = await once(cp, 'close')
  assert.equal(code, expectedCode, err)
  return code ? err : JSON.parse(out)
}
test.after(() => rmSync(home, { recursive: true, force: true }))
test('Desktop、Web 与自定义实例独立保存，CLI 和 stdio 每次选择运行中的实例', async t => {
  const entries = []
  const start = profile => {
    const entry = service({ workspaces: () => ({ profile }) }, console, { profile })
    entries.push(entry)
    return entry
  }
  const stdio = async (...args) => {
    const client = new Client({ name: 'test', version: '1' })
    t.after(() => client.close())
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [executable, 'mcp', ...args], env: { [homeVariable]: home },
    }))
    return async () => (await client.callTool({ name: 'workspaces', arguments: {} })).content[0].text
  }
  t.after(() => {
    for (const entry of entries) entry.dispose()
    rmSync(join(home, '.dsh'), { recursive: true, force: true })
  })
  const web = start('web')
  const w = await web.ready
  assert.equal(w.previousPort ?? w.port, 17432)
  assert.equal(w.connection, join(home, '.dsh/whaleport/connection.web.json'))
  assert.equal(w.profile, 'web')
  assert.ok(w.url, w.error)
  const query = ['workspaces']
  assert.deepEqual(await cli(query), { profile: 'web' })
  const automatic = await stdio()
  assert.equal(JSON.parse(await automatic()).profile, 'web')
  const desktop = start('desktop')
  const d = await desktop.ready
  assert.equal(d.previousPort ?? d.port, 17431)
  assert.equal(d.connection, connection)
  const snapshot = read()
  assert.equal(snapshot.pid, process.pid)
  assert.equal(snapshot.profile, 'desktop')
  const ambiguous = /desktop, web.*--profile/
  assert.match(await cli(query, '', 1), ambiguous)
  assert.match(await automatic(), ambiguous)
  for (const profile of ['desktop', 'web']) {
    assert.deepEqual(await cli(['--profile', profile, ...query]), { profile })
    assert.deepEqual(await cli([...query, '--profile=' + profile]), { profile })
  }
  assert.match(await cli([...query, '--profile', 'absent'], '', 1), /absent.*not running/)
  const pinnedDesktop = await stdio('--profile=desktop')
  assert.equal(JSON.parse(await pinnedDesktop()).profile, 'desktop')
  const pinned = await stdio('--profile', 'web')
  assert.equal(JSON.parse(await pinned()).profile, 'web')
  const custom = start('team /A')
  const c = await custom.ready
  assert.equal(c.profile, 'teamA')
  assert.equal(c.connection, join(home, '.dsh/whaleport/connection.teamA.json'))
  assert.ok(c.port > 0 && !('previousPort' in c))
  const saved = readFileSync(c.connection, 'utf8')
  const token = (await web.update({ action: 'token' })).token
  await web.update({ action: 'rotate' })
  assert.notEqual((await web.update({ action: 'token' })).token, token)
  await web.update({ action: 'titlePrefix', titlePrefixEnabled: false })
  const { port } = await web.update({ action: 'random' })
  await web.update({ action: 'start', port })
  assert.equal(JSON.parse(await pinned()).profile, 'web')
  await web.update({ action: 'stop' })
  assert.match(await pinned(), /web.*not running/)
  assert.match(await cli([...query, '--profile', 'web'], '', 1), /web.*not running/)
  assert.equal(readFileSync(c.connection, 'utf8'), saved)
  custom.dispose()
  assert.deepEqual(read(), snapshot)
  assert.equal(JSON.parse(await automatic()).profile, 'desktop')
  assert.deepEqual(await cli(query), { profile: 'desktop' })
})

test('CLI 提示更换 HTTP 客户端禁止的端口', async t => {
  mkdirSync(join(home, '.dsh/whaleport'), { recursive: true })
  t.after(() => rmSync(connection, { force: true }))
  writeFileSync(connection, JSON.stringify({ enabled: true, active: true, port: 6000, token: 'a'.repeat(64) }))
  const error = await cli(['workspaces', '--profile', 'desktop'], '', 1)
  assert.ok(error.includes('Port 6000 is blocked by the HTTP client. Choose a different port in WhalePort settings (for example 17431 or 17432).'))
  assert.doesNotMatch(error, /Cannot reach WhalePort/)
})

test('连接发现兼容旧配置，排除坏文件、失效 PID 与停服实例，严格校验 stdio 参数', async t => {
  const { resolveConnection, connectionPath } = await import('../src/local.js')
  const dir = join(home, '.dsh/whaleport')
  mkdirSync(dir, { recursive: true })
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const legacy = { enabled: true, active: true, port: 17431, token: 'a'.repeat(64) }
  const web = connectionPath('web')
  writeFileSync(web, JSON.stringify({ ...legacy, port: 17432, pid: process.pid }))
  assert.equal(resolveConnection().profile, 'web')
  writeFileSync(connection, JSON.stringify(legacy))
  assert.equal(resolveConnection('desktop').port, 17431)
  assert.equal(resolveConnection('web').port, 17432)
  assert.throws(() => resolveConnection(), /desktop, web.*--profile/)
  writeFileSync(web, '{')
  assert.equal(resolveConnection().profile, 'desktop')
  assert.throws(() => resolveConnection('web'), /web.*not running/)
  for (const patch of [{ pid: 2147483647 }, { pid: -1 }, { pid: null }, { active: false }, { enabled: false }]) {
    writeFileSync(connection, JSON.stringify({ ...legacy, ...patch }))
    assert.throws(() => resolveConnection(), /stopped/)
    assert.throws(() => resolveConnection('desktop'), /desktop.*not running/)
  }
  for (const value of [[], ['..'], ['a/b'], ['']])
    assert.match(await cli(['mcp', '--profile', ...value], '', 1), /--profile/)
  for (const bad of [['mcp', '--profiel', 'web'], ['mcp', 'extra']])
    assert.match(await cli(bad, '', 1), /Usage: whaleport mcp/)
})

test('宿主提供 Web profile 时，加载和卸载只更新 Web 配置', async t => {
  const { apply } = await import('../src/index.js')
  const { connectionPath } = await import('../src/local.js')
  const dir = join(home, '.dsh/whaleport')
  mkdirSync(dir, { recursive: true })
  const web = connectionPath('web')
  const saved = JSON.stringify({ enabled: false, port: 17432, token: 'b'.repeat(64) })
  writeFileSync(web, saved)
  const effects = []
  t.after(() => {
    for (const dispose of effects.reverse()) dispose()
    rmSync(dir, { recursive: true, force: true })
  })
  let settings
  apply({
    ...host().ctx,
    get: key => key === 'profileContext' ? { name: 'web' } : undefined,
    effect: fn => effects.push(fn()),
    webServer: { register(route) {
      if (route.path === '/api/whaleport/settings') settings = route
      return () => {}
    } },
    logger: console,
  })
  const req = {
    method: 'POST', headers: { 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() { yield Buffer.from('{"action":"status"}') },
  }
  let status
  await settings.handler(req, {
    writeHead: code => assert.equal(code, 200),
    end: body => { status = JSON.parse(body) },
  }, { principal: { kind: 'owner' } })
  assert.equal(status.profile, 'web')
  assert.equal(status.connection, web)
  for (const dispose of effects.splice(0).reverse()) dispose()
  assert.equal(JSON.parse(readFileSync(web)).pid, process.pid)
  assert.equal(lstatSync(connection, { throwIfNoEntry: false }), undefined)
})

test('Web 使用当前 Node，跨实例复用托管 CLI 和 Skill', async t => {
  const { runtimeNode, refreshShim, renderShim, uninstall, normalizeProfile } = await import('../src/local.js')
  for (const name of ['.', '..', '', '/']) assert.equal(normalizeProfile(name), 'desktop')
  assert.equal(runtimeNode({}, {}, process.execPath), process.execPath)
  assert.equal(runtimeNode({ DSH_PRIMARY_RUNTIME: home }, {}, process.execPath), process.execPath)
  assert.equal(runtimeNode({}, {}, home), null)
  assert.equal(runtimeNode({}, { electron: '1' }, process.execPath), null)
  assert.equal(runtimeNode(process.env, { electron: '1' }), nodePath)
  const macAppExec = join(home, 'DSH.app/Contents/MacOS/DeepSeek Harness')
  const macBundledNode = join(home, 'DSH.app/Contents/Resources/runtime/primary-runtime/dependencies/node/bin', windows ? 'node.exe' : 'node')
  mkdirSync(join(home, 'DSH.app/Contents/MacOS'), { recursive: true })
  mkdirSync(join(macBundledNode, '..'), { recursive: true })
  writeFileSync(macAppExec, '', { mode: 0o755 })
  assert.equal(runtimeNode({}, { electron: '1' }, macAppExec), null)
  writeFileSync(macBundledNode, '', { mode: 0o755 })
  assert.equal(runtimeNode({}, { electron: '1' }, macAppExec), macBundledNode)
  const winAppExec = join(home, 'DSH-win/DeepSeek Harness.exe')
  const winBundledNode = join(home, 'DSH-win/resources/runtime/primary-runtime/dependencies/node/bin', windows ? 'node.exe' : 'node')
  mkdirSync(join(winBundledNode, '..'), { recursive: true })
  writeFileSync(winAppExec, '', { mode: 0o755 })
  assert.equal(runtimeNode({}, { electron: '1' }, winAppExec), null)
  writeFileSync(winBundledNode, '', { mode: 0o755 })
  assert.equal(runtimeNode({}, { electron: '1' }, winAppExec), winBundledNode)
  assert.throws(() => install('cli', home), /runtime/)
  const { target } = install('cli', process.execPath)
  t.after(() => uninstall('cli'))
  const other = join(home, '网页 web $test%', 'node_modules/@yulaiz/dsh-whaleport')
  mkdirSync(join(other, 'bin'), { recursive: true })
  writeFileSync(join(other, 'package.json'), JSON.stringify({ name: '@yulaiz/dsh-whaleport' }))
  const entry = join(other, 'bin/whaleport.mjs')
  writeFileSync(entry, '')
  const shim = renderShim(process.execPath, entry)
  assert.match(shim, /^(?:rem|#) whaleport-shim-version: 1$/m)
  const legacy = windows
    ? '@echo off\r\nrem whaleport-managed\r\n' + shim.match(/^".*" %\*$/m)[0] + '\r\n'
    : shim.replace('# whaleport-shim-version: 1\n', '')
  for (const old of [legacy, shim.replace('version: 1', 'version: 0'), shim]) {
    writeFileSync(target, old)
    refreshShim(nodePath)
    assert.equal(readFileSync(target, 'utf8'), shim)
  }
  const newer = shim.replace('version: 1', 'version: 2')
  writeFileSync(target, newer)
  refreshShim(nodePath)
  assert.equal(readFileSync(target, 'utf8'), newer)
  install('cli', nodePath)
  assert.equal(readFileSync(target, 'utf8'), renderShim(nodePath, executable))
  refreshShim(process.execPath)
  assert.equal(readFileSync(target, 'utf8'), renderShim(nodePath, executable))
  const tempNode = join(home, windows ? 'temp-node.exe' : 'temp-node')
  writeFileSync(tempNode, '', { mode: 0o755 })
  writeFileSync(target, renderShim(tempNode, executable))
  refreshShim(process.execPath)
  assert.equal(readFileSync(target, 'utf8'), renderShim(tempNode, executable))
  rmSync(tempNode)
  refreshShim(process.execPath)
  assert.equal(readFileSync(target, 'utf8'), renderShim(process.execPath, executable))
  writeFileSync(target, shim)
  rmSync(entry)
  refreshShim(nodePath)
  assert.equal(readFileSync(target, 'utf8'), renderShim(nodePath, executable))
  mkdirSync(join(home, '.agents/skills'), { recursive: true })
  for (const { id, target } of links().slice(1)) {
    const source = join(other, 'skills', id)
    mkdirSync(source, { recursive: true })
    symlinkSync(source, target, windows ? 'junction' : 'dir')
    if (id === 'whaleport-cli') assert.equal(links().find(l => l.id === id).state, 'conflict')
    writeFileSync(join(source, 'SKILL.md'), '')
    const before = readlinkSync(target)
    assert.equal(install(id).state, 'linked')
    assert.equal(readlinkSync(target), before)
    uninstall(id)
    assert.ok(statSync(source).isDirectory())
    assert.equal(lstatSync(target, { throwIfNoEntry: false }), undefined)
  }
  const foreign = join(home, 'other-project')
  const foreignSkill = join(foreign, 'skills/whaleport-cli')
  const cliTarget = links().find(l => l.id === 'whaleport-cli').target
  mkdirSync(foreignSkill, { recursive: true })
  writeFileSync(join(foreignSkill, 'SKILL.md'), '')
  symlinkSync(foreignSkill, cliTarget, windows ? 'junction' : 'dir')
  t.after(() => rmSync(cliTarget, { force: true }))
  assert.equal(links().find(l => l.id === 'whaleport-cli').state, 'conflict')
  assert.throws(() => uninstall('whaleport-cli'), /conflict|Inspect/)
  assert.ok(lstatSync(cliTarget, { throwIfNoEntry: false })?.isSymbolicLink())
  writeFileSync(join(foreign, 'package.json'), JSON.stringify({ name: 'other-project' }))
  assert.equal(links().find(l => l.id === 'whaleport-cli').state, 'conflict')
  assert.throws(() => uninstall('whaleport-cli'), /conflict|Inspect/)
  assert.ok(lstatSync(cliTarget, { throwIfNoEntry: false })?.isSymbolicLink())
})

test('CLI 组合命令在 --wait 期间锁定首次选中的实例', async t => {
  const { connectionPath } = await import('../src/local.js')
  const dir = join(home, '.dsh/whaleport')
  mkdirSync(dir, { recursive: true })
  const webFile = connectionPath('web')
  const desktopHits = []
  const desktopPrompts = []
  const webHits = []
  let onResume
  const makeServer = (hits, handler) => createHttpServer((req, res) => {
    hits.push(req.url)
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(handler(req.url, body)))
    })
  })
  const desktopServer = makeServer(desktopHits, (url, body) => {
    if (url === '/v1/resume') {
      desktopPrompts.push(body.prompt)
      onResume?.()
      return { sessionId: 's1', status: 'accepted' }
    }
    return { sessionId: 's1', status: 'completed', reply: 'desktop-ok' }
  })
  const webServer = makeServer(webHits, () => ({ sessionId: 's1', status: 'completed', reply: 'web-ok' }))
  desktopServer.listen(0, '127.0.0.1')
  webServer.listen(0, '127.0.0.1')
  await Promise.all([once(desktopServer, 'listening'), once(webServer, 'listening')])
  t.after(() => {
    desktopServer.close()
    webServer.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const desktopConf = { port: desktopServer.address().port, token: 'd'.repeat(64), enabled: true, active: true, profile: 'desktop', pid: process.pid }
  const webConf = { port: webServer.address().port, token: 'w'.repeat(64), enabled: true, active: true, profile: 'web', pid: process.pid }

  writeFileSync(connection, JSON.stringify(desktopConf))
  onResume = () => writeFileSync(webFile, JSON.stringify(webConf))
  assert.match(await cli(['resume', 's1', '--prompt', '--profile=web'], '', 1), /ambiguous/)
  assert.deepEqual(await cli(['resume', 's1', '--prompt=--profile=web', '--wait']), {
    sessionId: 's1', status: 'completed', reply: 'desktop-ok',
  })
  assert.deepEqual(desktopPrompts, ['--profile=web'])
  assert.deepEqual(desktopHits, ['/v1/resume', '/v1/wait'])
  assert.deepEqual(webHits, [])

  rmSync(webFile, { force: true })
  desktopHits.length = 0
  writeFileSync(connection, JSON.stringify(desktopConf))
  onResume = () => {
    writeFileSync(connection, JSON.stringify({ ...desktopConf, enabled: false, active: false }))
    writeFileSync(webFile, JSON.stringify(webConf))
  }
  assert.match(await cli(['resume', 's1', '--prompt', 'hello', '--wait'], '', 1), /desktop.*not running/)
  assert.deepEqual(desktopHits, ['/v1/resume'])
  assert.deepEqual(webHits, [])
})

test('CLI respond 非法 JSON 指明输入来源并以 1 退出', async () => {
  assert.equal((await cli(['respond', 's', '--answers-json', '{bad'], '', 1)).trim(),
    'whaleport: Invalid JSON for --answers-json.')
  assert.equal((await cli(['respond', 's', '--stdin'], '{bad', 1)).trim(),
    'whaleport: Invalid JSON on stdin.')
})

test('冲突、启停、端口、轮换、普通 API、独立 CLI 和两种 MCP', async (t) => {
  const h = titleHost()
  const socket = await reserve()
  t.after(() => socket.close())
  const port = socket.address().port
  const entry = service(operations(h.ctx, { poll: 5, grace: 10 }))
  t.after(() => entry.dispose())
  await entry.ready
  const original = await entry.update({ action: 'status' })
  assert.deepEqual(original.titlePrefixParts, ['whaleport'])
  const saved = readFileSync(connection, 'utf8')
  await assert.rejects(entry.update({ action: 'start', port }), { code: 'EADDRINUSE' })
  assert.deepEqual(await entry.update({ action: 'status' }), original)
  assert.equal(readFileSync(connection, 'utf8'), saved)
  const free = await reserve()
  const next = free.address().port
  free.close()
  const { url } = await entry.update({ action: 'start', port: next })
  assert.equal(url, 'http://127.0.0.1:' + next)
  if (!windows) assert.equal(statSync(connection).mode & 0o777, 0o600)
  const headers = () => ({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + read().token })
  const post = (name, body, head = headers()) =>
    fetch(url + '/v1/' + name, { method: 'POST', headers: head, body: JSON.stringify(body) })
  const running = readFileSync(connection, 'utf8')
  await assert.rejects(entry.update({ action: 'start', port }), { code: 'EADDRINUSE' })
  assert.equal(readFileSync(connection, 'utf8'), running)
  const prefix = (titlePrefixEnabled, titlePrefixMode) =>
    entry.update({ action: 'titlePrefix', titlePrefixEnabled, titlePrefixMode })
  await assert.rejects(prefix('true', 'client'))
  await assert.rejects(prefix(false, 'other'))
  await prefix(true, 'tool')
  const before = headers()
  assert.equal((await post('models', {})).status, 200)
  await entry.update({ action: 'rotate' })
  assert.equal((await post('models', {}, before)).status, 401)
  assert.equal((await post('models', {}, { ...headers(), origin: 'http://example.org' })).status, 403)
  assert.equal((await post('dispatch', { ...task, unexpected: true })).status, 400)
  const request = () => h.listeners.get('approval/request')({ agent: h.agent, toolName: 'bash' }, assert.fail)
  const target = async () => {
    const { pendingDetails: [item] } = await (await post('status', { sessionId: 's' })).json()
    return { sessionId: 's', interactionId: item.interactionId }
  }
  assert.equal((await (await post('dispatch', { ...task, interactionMode: 'whaleport' })).json()).interactionMode, 'whaleport')
  const httpApproval = request()
  const locator = await target()
  assert.equal((await post('respond', { ...locator, decision: 'allow' })).status, 400)
  assert.equal((await post('respond', { ...locator, decision: 'reject' })).status, 200)
  assert.equal(await httpApproval, 'rejected')
  const originalText = '检查 "WhalePort" 输出\r\n保留 & %PATH% | < > 及尾部空格 '
  assert.equal(
    (await cli(['dispatch', '--model', task.model, '--effort', task.effort, '--interaction-mode', 'whaleport'], originalText)).interactionMode,
    'whaleport',
  )
  assert.equal(h.prompts[1].content[0].text, originalText)
  const cliApproval = request()
  assert.equal((await cli(['respond', 's', '--interaction-id', (await target()).interactionId, '--stdin'],
    '{"decision":"cancel"}')).settled, 'cancelled')
  assert.equal(await cliApproval, 'cancelled')
  const question = h.listeners.get('user-questions/request')({
    agent: h.agent, questions: [{ id: 'q', question: '?', multiSelect: true, options: [{ label: 'A' }, { label: 'B' }] }],
  }, assert.fail)
  await cli(['respond', 's', '--interaction-id', (await target()).interactionId, '--selected', 'A', '--selected', 'B'])
  assert.deepEqual(await question, { answers: [{ id: 'q', selected: ['A', 'B'] }] })
  const batch = h.listeners.get('user-questions/request')({
    agent: h.agent, questions: [
      { id: 'lang', question: 'Languages?', multiSelect: true, options: [{ label: '中文' }, { label: 'EN' }] },
      { id: 'note', question: 'Notes?' },
    ],
  }, assert.fail)
  const { interactionId } = await target()
  const answers = [{ id: 'lang', selected: ['中文', 'EN'] }, { id: 'note', custom: '保留 "引号"\nC:\\path & %' }]
  for (const flags of [[], ['--interaction-id', interactionId, '--call-id', 'other']])
    assert.match(await cli(['respond', 's', ...flags, '--custom', 'x'], '', 1), /exactly one of interactionId and callId/)
  assert.match(await cli(['respond', 's', '--stdin'], JSON.stringify({ sessionId: 'other', interactionId, answers }), 1),
    /Conflicting sessionId/)
  assert.equal((await cli(['respond', 's', '--stdin'], JSON.stringify({ interactionId, answers }))).settled, 'answered')
  assert.deepEqual((await batch).answers, [answers[0], { ...answers[1], selected: [] }])
  h.finish()
  assert.equal((await cli(['wait', 's'])).reply, '结果')
  let catalog
  for (const transport of [
    new StreamableHTTPClientTransport(new URL(url + '/mcp'), { requestInit: { headers: headers() } }),
    new StdioClientTransport({
      command: process.execPath, args: [executable, 'mcp'], env: { [homeVariable]: home },
    }),
  ]) {
    const client = new Client({ name: 'test', version: '1' })
    try {
      await client.connect(transport)
      const { tools } = await client.listTools()
      assert.ok(tools.some(tool => tool.name === 'respond'))
      assert.equal(tools.length, 15)
      if (catalog) assert.deepEqual(tools, catalog)
      catalog = tools
      for (const [name, args, key, value] of [
        ['permissions', {}, 'defaultPreset', 'read-only'],
        ['dispatch', { ...task, title: '检查', interactionMode: 'whaleport' }, 'interactionMode', 'whaleport'],
        ['result', { sessionId: 's' }, 'reply', '结果'],
      ]) {
        const res = await client.callTool({ name, arguments: args })
        assert.ok(!res.isError, res.content[0].text)
        assert.equal(JSON.parse(res.content[0].text)[key], value)
      }
      const approval = request()
      const response = await client.callTool({ name: 'respond', arguments: { ...await target(), decision: 'allow-once' } })
      assert.ok(!response.isError, response.content[0].text)
      assert.equal(await approval, 'allowed-once')
      assert.equal(h.titles.at(-1), '[MCP] 检查')
    } finally {
      await client.close()
    }
  }
  assert.equal(h.prompts.length, 4)
  const route = async interactionMode => (await post('resume', { sessionId: 's', prompt: 'go', interactionMode })).json()
  assert.equal((await route('desktop')).interactionMode, 'desktop')
  assert.equal((await cli(['resume', 's', '--prompt', 'go', '--interaction-mode', 'whaleport'])).interactionMode, 'whaleport')
  h.active.push({ state: 'continued', callId: 'late', questions: [{ id: 'q', question: 'Why?' }] })
  await cli(['respond', 's', '--call-id', 'late', '--answers-json', '[{"id":"q","custom":"reason"}]'])
  assert.deepEqual(h.replies.at(-1).answer.answers, [{ id: 'q', selected: [], custom: 'reason' }])
  h.active.length = 0
  assert.equal((await cli(['permissions', 's'])).current.preset, 'read-only')
  const follow = (title, head) => post('resume', { sessionId: 's', prompt: '继续', title }, head).then(r => r.json())
  assert.equal((await follow('检查')).title, '[HTTP] 检查')
  assert.equal((await follow('检查', { ...headers(), 'X-WhalePort-Source': 'bad' })).title, '[HTTP] 检查')
  const send = () => cli(['resume', 's', '--title', '检查', '--permission', 'auto', '--client', '[Codex]', '--prompt', '继续'])
  assert.equal((await send()).title, '[CLI] 检查')
  const combined = await entry.update({ action: 'titlePrefix', titlePrefixEnabled: true,
    titlePrefixParts: ['tool', 'client', 'whaleport', 'client'] })
  assert.deepEqual(combined.titlePrefixParts, ['whaleport', 'client', 'tool'])
  assert.deepEqual(read().titlePrefixParts, combined.titlePrefixParts)
  assert.equal(Object.hasOwn(read(), 'titlePrefixMode'), false)
  assert.equal((await send()).title, '[WPort][Codex][CLI] 检查')
  await prefix(true, 'client')
  assert.equal((await send()).title, '[Codex] 检查')
  const create = t.mock.method(h.ctx.sessionController, 'create')
  for (const titlePrefixParts of [['client'], ['whaleport', 'client']]) {
    await entry.update({ action: 'titlePrefix', titlePrefixEnabled: true, titlePrefixParts })
    const count = h.prompts.length
    for (const [op, body] of [['dispatch', task], ['dispatch', { ...task, client: '[]' }],
      ['resume', { sessionId: 's', prompt: '继续', title: '检查' }]]) {
      const response = await post(op, body)
      assert.equal(response.status, 400)
      assert.match((await response.json()).error, /Client name is required.*Pass client/)
    }
    assert.equal(create.mock.callCount(), 0)
    assert.equal(h.prompts.length, count)
    assert.equal((await follow()).sessionId, 's')
    assert.equal(h.prompts.length, count + 1)
  }
  await prefix(false, 'client')
  assert.equal((await post('dispatch', task)).status, 200)
  assert.equal((await send()).title, '检查')
  await entry.update({ action: 'stop' })
  assert.equal(read().enabled, false)
  entry.dispose()
  assert.equal(h.listeners.size, 0)
  const reload = service(operations(host().ctx))
  t.after(() => reload.dispose())
  assert.equal((await reload.ready).titlePrefixEnabled, false)
  assert.deepEqual(read().titlePrefixParts, ['client'])
  await assert.rejects(fetch(url))
})
test('派发改名、权限写入或投递失败后不残留交互接管', async t => {
  for (const step of ['rename', 'set', 'prompt']) {
    const h = titleHost()
    const api = operations(h.ctx)
    t.after(() => api.dispose())
    const owner = step === 'set' ? h.presets : h.ctx.sessionController
    owner[step] = async () => { throw Error(step + ' failed') }
    await assert.rejects(api.dispatch({ ...task, title: '检查', permission: 'read-only' }), new RegExp(step + ' failed'))
    assert.equal(h.prompts.length, 0)
    assert.equal((await api.status({ sessionId: 's' })).interactionMode, undefined)
    assert.equal(await h.listeners.get('approval/request')({ agent: h.agent }, () => 'desktop'), 'desktop')
  }
})

test('加载时端口冲突则自动换端口，随机端口只返回草稿', async (t) => {
  const occupied = await reserve()
  t.after(() => occupied.close())
  const previousPort = occupied.address().port
  const token = 'b'.repeat(64)
  writeFileSync(connection, JSON.stringify({ port: previousPort, enabled: true, active: false, token }))
  const entry = service(operations(host().ctx))
  t.after(() => entry.dispose())

  const status = await entry.ready
  assert.equal(status.previousPort, previousPort)
  assert.notEqual(status.port, previousPort)
  assert.equal(status.url, 'http://127.0.0.1:' + status.port)
  const { titlePrefixEnabled, titlePrefixParts, preferencesWritable, ...legacy } = read()
  assert.equal(titlePrefixEnabled, true)
  assert.deepEqual(titlePrefixParts, ['whaleport'])
  assert.equal(preferencesWritable, false)
  assert.deepEqual(legacy, { port: status.port, enabled: true, active: true, token, profile: 'desktop', pid: process.pid })
  assert.deepEqual(await entry.update({ action: 'status' }), status)

  const draft = await entry.update({ action: 'random' })
  const { titlePrefixEnabled: enabledPrefix, titlePrefixParts: parts, ...portDraft } = draft
  assert.equal(enabledPrefix, true)
  assert.deepEqual(parts, ['whaleport'])
  assert.deepEqual(Object.keys(portDraft), ['port'])
  assert.ok(Number.isInteger(draft.port) && draft.port > 0 && draft.port <= 65535)
  assert.notEqual(draft.port, previousPort)
  assert.notEqual(draft.port, status.port)
  assert.deepEqual(await entry.update({ action: 'status' }), status)
  assert.equal(read().port, status.port)

  const switched = await entry.update({ action: 'start', port: draft.port })
  assert.equal(switched.port, draft.port)
  assert.equal(switched.previousPort, undefined)
  assert.equal(read().port, draft.port)
  await assert.rejects(fetch(status.url))
  const response = await fetch(switched.url + '/v1/models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: '{}',
  })
  assert.equal(response.status, 200)
  await response.arrayBuffer()
  await entry.update({ action: 'stop' })
})
test('插件只刷新已有托管入口，缺少内置运行时时使用当前 Node', async () => {
  const { target } = links()[0]
  mkdirSync(join(home, '.dsh/whaleport'), { recursive: true })
  writeFileSync(connection, JSON.stringify({ port: 17431, enabled: true, token: 'c'.repeat(64) }))
  async function load(logger) {
    const instance = service(operations(host().ctx), logger)
    try { return await instance.ready } finally { instance.dispose() }
  }
  await load()
  assert.equal(links()[0].state, 'missing')
  install('cli')
  const shim = readFileSync(target, 'utf8')
  assert.ok(shim.includes(windows ? nodePath.replaceAll('%','%%') : nodePath))
  assert.ok(shim.includes(executable))
  if (!windows) assert.equal(statSync(target).mode & 0o777, 0o755)
  writeFileSync(target, (windows ? 'rem ' : '# ') + 'whaleport-managed\nold paths')
  await load()
  assert.equal(readFileSync(target, 'utf8'), shim)
  const moved = runtime + ' moved'
  renameSync(runtime, moved)
  process.env.DSH_PRIMARY_RUNTIME = moved
  try {
    if (!windows && process.getuid() !== 0) {
      const warnings = []
      chmodSync(target, 0o444)
      try {
        assert.ok((await load({ warn: message => warnings.push(message) })).url)
        assert.equal(warnings.length, 1)
        assert.equal(readFileSync(target, 'utf8'), shim)
      } finally { chmodSync(target, 0o755) }
    }
    await load()
    assert.equal(readFileSync(target, 'utf8'), shim.replace(runtime, moved))
  } finally {
    renameSync(moved, runtime)
    process.env.DSH_PRIMARY_RUNTIME = runtime
  }
  await load()
  assert.equal(readFileSync(target, 'utf8'), shim)
  const mtime = statSync(target).mtimeMs
  await load()
  assert.equal(statSync(target).mtimeMs, mtime)
  writeFileSync(target, 'unmanaged')
  await load()
  assert.equal(readFileSync(target, 'utf8'), 'unmanaged')
  rmSync(target)
  delete process.env.DSH_PRIMARY_RUNTIME
  try {
    const status = await load()
    assert.equal(status.nodePath, process.execPath)
    assert.ok(status.url)
    assert.equal((await cli(['install', 'cli'])).state, 'linked')
  } finally { process.env.DSH_PRIMARY_RUNTIME = runtime }
})

test('重复安装、同名普通文件和失效链接', () => {
  assert.equal(install('cli').state, 'linked')
  assert.equal(install('cli').state, 'linked')
  install('whaleport-cli')
  const dest = links()[2].target
  writeFileSync(dest, '保留')
  assert.throws(() => install('whaleport-mcp'))
  assert.equal(readFileSync(dest, 'utf8'), '保留')
  rmSync(dest)
  symlinkSync(join(home, 'unknown'), dest, windows ? 'junction' : 'dir')
  assert.throws(() => install('whaleport-mcp'))
  rmSync(dest)
})
test('宿主设置路由、组件卸载与插件卸载', async (t) => {
  const { apply } = await import('../src/index.js')
  const effects = []
  const disposeEffects = () => {
    for (const dispose of effects.splice(0).reverse()) dispose()
  }
  t.after(disposeEffects)
  const routes = new Map()
  apply({
    ...host().ctx,
    webServer: {
      register: (r) => {
        assert.equal(r.kind, 'exact')
        routes.set(r.path, r)
        return () => routes.delete(r.path)
      },
    },
    effect: (fn) => effects.push(fn()),
    logger: console,
  })
  const { createServer } = await import('node:http')
  let kind = 'guest'
  const server = createServer((req, res) => routes.get(req.url).handler(req, res, { principal: { kind } })).listen(
    0,
    '127.0.0.1',
  )
  t.after(() => server.close())
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const request = (data, source = origin) =>
    fetch(origin + '/api/whaleport/settings', {
      method: 'POST',
      headers: { Origin: source, 'Content-Type': 'Application/JSON ; charset=utf-8' },
      body: JSON.stringify(data),
    })
  assert.equal((await request({ action: 'token' })).status, 403)
  const banner = '/api/whaleport/banner'
  assert.equal((await fetch(origin + banner)).status, 403)
  kind = 'owner'
  const image = await fetch(origin + banner, { headers: { Origin: origin } })
  assert.equal(image.status, 200)
  assert.equal(image.headers.get('content-type'), 'image/webp')
  assert.equal(image.headers.get('cache-control'), 'private, max-age=3600')
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), readFileSync('assets/whaleport.webp'))
  assert.equal((await fetch(origin + banner, { method: 'POST' })).status, 405)
  assert.equal((await fetch(origin + banner, { headers: { Origin: 'https://example.org' } })).status, 403)
  let status
  await routes.get(banner).handler({ method: 'GET', headers: {}, socket: { remoteAddress: '192.0.2.1' } },
    { writeHead(code) { status = code }, end() {} }, { principal: { kind } })
  assert.equal(status, 403)
  assert.equal((await request({ action: 'token' }, 'https://example.org')).status, 403)
  const free = await reserve()
  const port = free.address().port
  free.close()
  const info = await (await request({ action: 'start', port })).json()
  assert.ok(info.url)
  assert.equal(info.profile, 'desktop')
  assert.equal(info.nodePath, nodePath)
  assert.equal(info.home, home)
  assert.equal(info.token, undefined)
  assert.equal((await (await request({ action: 'token' })).json()).token, read().token)
  const conflict = await request({ action: 'start', port: server.address().port })
  assert.equal(conflict.status, 400)
  const failure = await conflict.json()
  assert.deepEqual(failure, { error: failure.error, code: 'EADDRINUSE' })
  assert.match(failure.error, /EADDRINUSE/)
  assert.equal((await (await request({ action: 'status' })).json()).url, info.url)
  const random = await request({ action: 'random' })
  assert.equal(random.status, 200)
  const draft = await random.json()
  const { titlePrefixEnabled: enabledPrefix, titlePrefixParts: parts, ...portDraft } = draft
  assert.equal(enabledPrefix, true)
  assert.deepEqual(parts, ['whaleport'])
  assert.deepEqual(Object.keys(portDraft), ['port'])
  assert.ok(Number.isInteger(draft.port))
  const saved = readFileSync(connection, 'utf8')
  for (const id of ['cli', 'whaleport-cli', 'whaleport-mcp', 'whaleport-http']) {
    const { target, source } = links().find((link) => link.id === id)
    assert.equal((await request({ action: 'install', id })).status, 200)
    if (id === 'cli') {
      assert.ok(lstatSync(target).isFile())
      assert.ok(readFileSync(target, 'utf8').includes('whaleport-managed'))
    } else assert.ok(lstatSync(target).isSymbolicLink())
    for (let i = 0; i < 2; i++) {
      const response = await request({ action: 'uninstall', id })
      assert.equal(response.status, 200)
      const status = await response.json()
      assert.equal(status.links.find((link) => link.id === id).state, 'missing')
      assert.equal(status.url, info.url)
      assert.throws(() => lstatSync(target), { code: 'ENOENT' })
      assert.ok(statSync(source))
    }
  }
  const unknown = await request({ action: 'uninstall', id: 'unknown' })
  assert.equal(unknown.status, 400)
  assert.deepEqual(await unknown.json(), { error: 'Unknown component.' })

  const { target } = links().find((link) => link.id === 'cli')
  const external = join(home, 'external')
  writeFileSync(external, '外部文件')
  const conflicts = [
    [() => writeFileSync(target, '同名文件'), () => assert.equal(readFileSync(target, 'utf8'), '同名文件')],
    [() => mkdirSync(target), () => assert.ok(lstatSync(target).isDirectory())],
    ...(windows ? [] : [
      [() => symlinkSync('missing', target, 'file'), () => assert.equal(readlinkSync(target), 'missing')],
      [() => symlinkSync(external, target, 'file'), () => assert.equal(readlinkSync(target), external)],
    ]),
  ]
  for (const [prepare, verify] of conflicts) {
    prepare()
    assert.equal((await request({ action: 'install', id: 'cli' })).status, 400)
    const response = await request({ action: 'uninstall', id: 'cli' })
    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), {
      error: 'The target already exists or cannot be checked. Inspect ' + target,
    })
    verify()
    rmSync(target, { recursive: true })
  }
  assert.equal(readFileSync(external, 'utf8'), '外部文件')
  assert.equal(readFileSync(connection, 'utf8'), saved)

  disposeEffects()
  assert.equal(routes.size, 0)
  assert.equal(read().active, false)
  await assert.rejects(fetch(info.url))
})
test('连接配置损坏时保留原文件，显式启动后恢复，重复绑定同一端口', async (t) => {
  const free = await reserve()
  const port = free.address().port
  free.close()
  mkdirSync(join(home, '.dsh/whaleport'), { recursive: true })
  for (const raw of ['{"token":"private', 'null', '{"enabled":true,"port":0}']) {
    writeFileSync(connection, raw)
    const entry = service(operations(host().ctx))
    t.after(() => entry.dispose())
    const info = await entry.ready
    assert.deepEqual(info.titlePrefixParts, ['whaleport'])
    assert.equal(info.titlePrefixEnabled, true)
    assert.equal(info.url, null)
    assert.equal(info.enabled, false)
    assert.match(info.error, /connection settings/)
    assert.doesNotMatch(info.error, /private/)
    assert.equal(readFileSync(connection, 'utf8'), raw)
    await assert.rejects(entry.update({ action: 'token' }), /connection settings/)
    for (let i = 0; i < 5; i++) {
      const next = await entry.update({ action: 'start', port })
      assert.ok(next.url)
      assert.equal(next.error, null)
      assert.equal(read().active, true)
    }
    assert.match((await entry.update({ action: 'token' })).token, /^[a-f0-9]{64}$/)
    entry.dispose()
  }
})
test('CLI 安装参数、缺失配置和非 JSON 服务返回可操作的错误提示', async (t) => {
  const { execFileSync } = await import('node:child_process')
  const fail = (args, pattern) =>
    assert.throws(() => execFileSync(process.execPath, [executable, ...args], { stdio: 'pipe' }), pattern)
  mkdirSync(join(home, '.dsh/whaleport'), { recursive: true })
  rmSync(connection, { force: true })
  fail(['install'], /Usage: whaleport install/)
  fail(['install', 'cli', 'extra'], /Usage: whaleport install/)
  fail(['workspaces'], /WhalePort settings/)
  writeFileSync(connection, '{"token":"private')
  fail(['workspaces'], /WhalePort settings/)
  const { createServer } = await import('node:http')
  const wrong = createServer((req, res) => res.end('<html>')).listen(0, '127.0.0.1')
  t.after(() => wrong.close())
  await once(wrong, 'listening')
  writeFileSync(connection, JSON.stringify({
    port: wrong.address().port, enabled: true, active: true, token: 'a'.repeat(64),
  }))
  const cp = spawn(process.execPath, [executable, 'workspaces'])
  let err = ''
  cp.stderr.on('data', (b) => (err += b))
  assert.equal((await once(cp, 'close'))[0], 1)
  assert.match(err, /WhalePort settings/)
  assert.doesNotMatch(err, /html/)
})
test('停服转交已有和后续交互，任务继续，重启后新任务恢复接管', async t => {
  const h = titleHost(), api = operations(h.ctx), entry = service(api)
  t.after(() => entry.dispose())
  const { port } = await entry.update({ action: 'random' })
  const start = () => entry.update({ action: 'start', port })
  await start()
  await api.dispatch(task)
  h.state.running = true
  const id = { sessionId: 's' }
  const approve = () => h.listeners.get('approval/request')({ agent: h.agent }, () => 'allowed-once')
  const approval = approve()
  const question = h.listeners.get('user-questions/request')({
    agent: h.agent, questions: [{ id: 'q', question: '?' }],
  }, () => 'desktop')
  assert.equal((await api.status(id)).pendingDetails.length, 2)
  await entry.update({ action: 'stop' })
  const snapshot = await api.status(id)
  assert.equal(snapshot.status, 'running')
  assert.deepEqual(snapshot.pendingDetails, [])
  assert.equal(await approval, 'allowed-once')
  assert.equal(await question, 'desktop')
  assert.equal(await approve(), 'allowed-once')
  await start()
  h.state.running = false
  await api.dispatch(task)
  const next = approve()
  const [detail] = (await api.status(id)).pendingDetails
  await api.respond({ ...id, interactionId: detail.interactionId, decision: 'reject' })
  assert.equal(await next, 'rejected')
})

test('CLI 与 stdio 分段等待，预算耗尽、需要输入和取消时停止', async t => {
  const slices = [], started = Promise.withResolvers(), aborted = Promise.withResolvers()
  const entry = service({
    async wait({ sessionId, timeoutMs }, signal) {
      slices.push(timeoutMs)
      if (sessionId === 'cancel') {
        started.resolve()
        await once(signal, 'abort')
        aborted.resolve()
      }
      if (sessionId === 'expire') await new Promise(resolve => setTimeout(resolve, timeoutMs + 5))
      if (sessionId === 'input-required' && slices.length === 1) await new Promise(resolve => setTimeout(resolve, 20))
      return { sessionId, status: slices.length === 1 ? 'timeout' : sessionId }
    },
  })
  t.after(() => entry.dispose())
  const { port } = await entry.update({ action: 'random' })
  await entry.update({ action: 'start', port })
  assert.equal((await cli(['wait', 'completed', '--timeout-ms', '300000'])).status, 'completed')
  assert.deepEqual(slices, [240000, 240000])
  const client = new Client({ name: 'test', version: '1' })
  t.after(() => client.close())
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [executable, 'mcp'], env: { [homeVariable]: home },
  }))
  async function wait(sessionId, timeoutMs, signal) {
    slices.length = 0
    const result = await client.callTool({ name: 'wait', arguments: { sessionId, timeoutMs } }, undefined, { signal })
    return JSON.parse(result.content[0].text).status
  }
  assert.equal(await wait('input-required', 30000), 'input-required')
  assert.equal(slices.length, 2)
  assert.equal(slices[0], 30000)
  assert.ok(slices[1] > 0 && slices[1] < slices[0])
  assert.equal(await wait('expire', 40), 'timeout')
  assert.deepEqual(slices, [40])
  const controller = new AbortController()
  const cancelled = assert.rejects(wait('cancel', 300000, controller.signal))
  await started.promise
  controller.abort()
  await cancelled
  await aborted.promise
 assert.deepEqual(slices, [240000])
})

test('HTTP 与两种 MCP 提供 progress、sessions、stop、configure、preferences、setPreferences 共 15 个工具，wait 超过 30 分钟仍被拒绝', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5, grace: 10 })
  const entry = service(api)
  t.after(() => entry.dispose())
  await entry.ready
  const { port } = await entry.update({ action: 'random' })
  const { url } = await entry.update({ action: 'start', port })
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + read().token }
  const post = (name, body) => fetch(url + '/v1/' + name, { method: 'POST', headers, body: JSON.stringify(body) })
  assert.equal((await (await post('dispatch', task)).json()).sessionId, 's')
  h.items.push(
    { sessionId: 's', cwd: process.cwd(), running: false, updatedAt: 2, origin: 'user', projections: { values: { title: 'Review task' } } },
    { sessionId: 'sub', cwd: process.cwd(), running: true, updatedAt: 3, origin: 'subagent', parentSessionId: 's' },
  )
  const listed = await (await post('sessions', { query: 'REVIEW', limit: 5 })).json()
  assert.deepEqual(listed.sessions.map(s => [s.sessionId, s.interactionMode, s.permission]), [['s', 'whaleport', 'read-only']])
  h.state.running = true
  const stopped = await (await post('stop', { sessionId: 's' })).json()
  assert.equal(stopped.accepted, true)
  assert.equal(stopped.stopped, undefined)
  assert.deepEqual(h.cancels, [{ sessionId: 's' }])
  h.state.running = false
  const configured = await (await post('configure', { sessionId: 's', autoHandoff: false, interactionMode: 'desktop' })).json()
  assert.equal(configured.autoHandoff, false)
  assert.equal(configured.interactionMode, 'desktop')
  assert.equal(configured.permission, 'read-only')
  assert.equal(configured.handedOffCount, 0)
  for (const [name, body] of [['configure', { sessionId: 's' }], ['stop', {}], ['sessions', { limit: 101 }],
    ['wait', { sessionId: 's', timeoutMs: 1800001 }]])
    assert.equal((await post(name, body)).status, 400)
  // progress 为只读操作：返回最新步骤与游标，非法 limit、缺少会话或不属于该树的子代理均返回 400。
  h.finish()
  assert.equal((await post('wait', { sessionId: 's', timeoutMs: 1800000 })).status, 200)
  const progressed = await (await post('progress', { sessionId: 's', limit: 5 })).json()
  assert.equal(progressed.sessionId, 's')
  assert.deepEqual(progressed.steps.map(s => s.type), ['turn-start', 'assistant', 'turn-end'])
  assert.equal(progressed.truncated, false)
  assert.deepEqual(await (await post('progress', { sessionId: 's', sinceCursor: progressed.cursor })).json(), {
    sessionId: 's', agentId: 's', cursor: progressed.cursor, lastActivityAt: progressed.lastActivityAt, steps: [], truncated: false,
  })
  assert.deepEqual((await (await post('progress', { sessionId: 's', limit: 1 })).json()).steps.map(s => s.type), ['turn-end'])
  // configure 热改模型与强度：单独传 effort 沿用当前模型，selection 表示会话已记录的选择。
  assert.deepEqual((await (await post('configure', { sessionId: 's', effort: 'max' })).json()).selection, { provider: 'zai', model: 'glm', reasoningEffort: 'max' })
  assert.deepEqual((await (await post('configure', { sessionId: 's', model: 'zai/glm', effort: 'max', autoHandoff: true })).json()).selection, { provider: 'zai', model: 'glm', reasoningEffort: 'max' })
  for (const [name, body] of [['progress', { sessionId: 's', limit: 51 }], ['progress', {}], ['progress', { sessionId: 's', agentId: 'nope' }],
    ['configure', { sessionId: 's', model: 'x/y' }], ['configure', { sessionId: 's', effort: 'low' }]])
    assert.equal((await post(name, body)).status, 400)
  for (const transport of [
    new StreamableHTTPClientTransport(new URL(url + '/mcp'), { requestInit: { headers } }),
    new StdioClientTransport({ command: process.execPath, args: [executable, 'mcp'], env: { [homeVariable]: home } }),
  ]) {
    const client = new Client({ name: 'test', version: '1' })
    try {
      await client.connect(transport)
      const { tools } = await client.listTools()
      assert.deepEqual(tools.map(tool => tool.name), [
        'models', 'workspaces', 'permissions', 'dispatch', 'resume', 'respond', 'status', 'wait', 'result', 'progress', 'sessions', 'stop', 'configure', 'preferences', 'setPreferences',
      ])
      const call = async (name, args) => {
        const res = await client.callTool({ name, arguments: args })
        return res.isError ? res.content[0].text : JSON.parse(res.content[0].text)
      }
      assert.deepEqual((await call('sessions', { query: 'review' })).sessions.map(s => s.sessionId), ['s'])
      h.state.running = true
      assert.equal((await call('stop', { sessionId: 's' })).accepted, true)
      h.state.running = false
      assert.equal((await call('configure', { sessionId: 's', interactionMode: 'whaleport' })).interactionMode, 'whaleport')
      assert.deepEqual((await call('configure', { sessionId: 's', effort: 'max' })).selection, { provider: 'zai', model: 'glm', reasoningEffort: 'max' })
      assert.deepEqual((await call('progress', { sessionId: 's', limit: 2 })).steps.map(s => s.type), ['assistant', 'turn-end'])
      assert.equal('activeSubagents' in (await call('progress', { sessionId: 's' })), false)
      assert.match(await call('progress', { sessionId: 's', agentId: 'nope' }), /not found/)
      assert.match(await call('configure', { sessionId: 's', model: 'x/y' }), /catalog/)
      assert.equal((await call('wait', { sessionId: 's', timeoutMs: 1800000 })).status, 'completed')
      assert.match(await call('wait', { sessionId: 's', timeoutMs: 1800001 }), /timeoutMs/)
      assert.match(await call('wait', { sessionId: 's', timeoutMs: 86400000 }), /timeoutMs/)
    } finally {
      await client.close()
    }
  }
  assert.equal(h.cancels.length, 3)
})

test('CLI wait、dispatch --wait 与 resume --wait 以 240 秒分片支持 24 小时 --timeout-ms 与 --until-done，遇 input-required、runtimeErrors 或连接错误立即退出', async t => {
  const slices = [], script = []
  const entry = service({
    async dispatch() { return { sessionId: 's', status: 'accepted' } },
    async resume() { return { sessionId: 's', status: 'accepted' } },
    async wait({ sessionId, timeoutMs }) {
      slices.push(timeoutMs)
      assert.ok(timeoutMs >= 1 && timeoutMs <= 1800000, 'slice ' + timeoutMs)
      const next = script.shift()
      if (next) return { sessionId, ...next }
      await new Promise(resolve => setTimeout(resolve, 10))
      return { sessionId, status: 'timeout' }
    },
  })
  t.after(() => entry.dispose())
  await entry.ready
  const { port } = await entry.update({ action: 'random' })
  await entry.update({ action: 'start', port })
  const run = async (args, stdin = '') => {
    const cp = spawn(process.execPath, [executable, ...args])
    let out = '',
      err = ''
    cp.stdout.on('data', (b) => (out += b))
    cp.stderr.on('data', (b) => (err += b))
    cp.stdin.end(stdin)
    const [code] = await once(cp, 'close')
    return { code, err, ...(out ? { result: JSON.parse(out) } : {}) }
  }
  // A six-hour budget is accepted and keeps sending 240 s slices until the session completes.
  script.push({ status: 'timeout' }, { status: 'timeout' }, { status: 'completed', reply: 'done' })
  assert.equal((await run(['wait', 's', '--timeout-ms', '21600000'])).result.reply, 'done')
  assert.deepEqual(slices, [240000, 240000, 240000])
  // The 24-hour boundary is accepted; one millisecond more fails before any request.
  slices.length = 0
  script.push({ status: 'completed' })
  assert.equal((await run(['wait', 's', '--timeout-ms', '86400000'])).code, 0)
  assert.equal((await run(['wait', 's', '--timeout-ms', '86400001'])).code, 1)
  assert.deepEqual(slices, [240000])
  // --until-done has no deadline: timeouts continue until input-required returns with exit code 2.
  slices.length = 0
  script.push({ status: 'timeout' }, { status: 'timeout' }, { status: 'input-required', pendingDetails: [{ interactionId: 'i' }] })
  const input = await run(['wait', 's', '--until-done'])
  assert.equal(input.code, 2)
  assert.equal(input.result.status, 'input-required')
  assert.deepEqual(slices, [240000, 240000, 240000])
  // A runtime error returns at once with the real running status and exit code 2.
  slices.length = 0
  script.push({ status: 'running', runtimeErrors: [{ code: 'QUOTA', message: 'quota exhausted' }] })
  const quota = await run(['wait', 's', '--until-done'])
  assert.equal(quota.code, 2)
  assert.equal(quota.result.status, 'running')
  assert.equal(quota.result.runtimeErrors[0].code, 'QUOTA')
  assert.deepEqual(slices, [240000])
  // A small budget is spent in shrinking slices before a final timeout exits with code 2.
  slices.length = 0
  const expired = await run(['wait', 's', '--timeout-ms', '100'])
  assert.equal(expired.code, 2)
  assert.equal(expired.result.status, 'timeout')
  assert.ok(slices.length > 1 && slices.every(ms => ms <= 100), slices.join())
  // dispatch --wait and resume --wait share the slicing for --until-done and long budgets.
  slices.length = 0
  script.push({ status: 'timeout' }, { status: 'completed', reply: 'ok' })
  const dispatched = await run(['dispatch', '--model', 'zai/glm', '--prompt', 'go', '--wait', '--until-done'])
  assert.equal(dispatched.code, 0)
  assert.equal(dispatched.result.status, 'completed')
  assert.equal(JSON.parse(dispatched.err).status, 'accepted')
  assert.deepEqual(slices, [240000, 240000])
  slices.length = 0
  script.push({ status: 'timeout' }, { status: 'failed', reason: 'error', error: { code: 'RATE_LIMIT', message: 'busy' } })
  const resumed = await run(['resume', 's', '--prompt', 'go', '--wait', '--timeout-ms', '2000000'])
  assert.equal(resumed.code, 2)
  assert.equal(resumed.result.error.code, 'RATE_LIMIT')
  assert.deepEqual(slices, [240000, 240000])
  // A connection failure ends the wait at once with exit code 1 instead of re-sending.
  await entry.update({ action: 'stop' })
  const gone = await run(['wait', 's', '--until-done'])
  assert.equal(gone.code, 1)
  assert.match(gone.err, /WhalePort settings/)
})

test('dispatch 与 resume 回执附带 profile 与 autoHandoff，sessions、stop、configure、progress 解析 CLI 参数并校验互斥与位置参数', async t => {
  const h = titleHost(), api = operations(h.ctx, { poll: 5, grace: 10 })
  const seen = []
  for (const name of ['dispatch', 'resume', 'sessions', 'stop', 'configure', 'progress']) {
    const original = api[name]
    t.mock.method(api, name, function (...args) {
      seen.push([name, args[0]])
      return original.apply(this, args)
    })
  }
  h.ctx.get = key => ({
    permissionPresets: h.presets,
    commands: { execute: async (agent, command) => {
      h.presets.set(agent.session, command.slice('/permission '.length))
      return { result: { kind: 'success' } }
    } },
  })[key]
  const entry = service(api)
  t.after(() => entry.dispose())
  await entry.ready
  const { port } = await entry.update({ action: 'random' })
  await entry.update({ action: 'start', port })
  const sent = name => seen.filter(([n]) => n === name).at(-1)[1]
  h.items.push(
    { sessionId: 's', cwd: process.cwd(), running: false, updatedAt: 2, origin: 'user', projections: { values: { title: 'Review' } } },
    { sessionId: 'cold', cwd: process.cwd(), running: false, updatedAt: 1, origin: 'user', projections: { values: { title: 'Other' } } },
  )
  // Receipts carry the selected profile and the effective autoHandoff.
  const created = await cli(['dispatch', '--model', task.model, '--effort', task.effort, '--prompt', 'go', '--no-auto-handoff'])
  assert.equal(created.profile, 'desktop')
  assert.equal(created.autoHandoff, false)
  assert.equal(sent('dispatch').autoHandoff, false)
  h.finish()
  const resumed = await cli(['resume', 's', '--prompt', 'go', '--auto-handoff'])
  assert.equal(resumed.profile, 'desktop')
  assert.equal(resumed.autoHandoff, true)
  assert.equal(sent('resume').autoHandoff, true)
  // sessions: --cwd becomes absolute, --query is text and --limit becomes a number; a value that
  // looks like --profile belongs to --query instead of the profile scan.
  assert.deepEqual((await cli(['sessions', '--cwd', '.', '--query', 'review', '--limit', '1'])).sessions.map(s => s.sessionId), ['s'])
  assert.deepEqual(sent('sessions'), { cwd: process.cwd(), query: 'review', limit: 1 })
  assert.deepEqual(await cli(['sessions', '--query=--profile=web', '--limit=2']), { sessions: [] })
  assert.deepEqual(sent('sessions'), { query: '--profile=web', limit: 2 })
  assert.match(await cli(['sessions', '--limit', '--profile=web'], '', 1), /ambiguous/)
  // stop and configure take exactly one session ID and map the flags.
  h.state.running = true
  assert.equal((await cli(['stop', 's'])).accepted, true)
  assert.deepEqual(sent('stop'), { sessionId: 's' })
  h.children.push({ kind: 'child', id: 'c1', parentId: 's', mode: 'continuable', activity: 'running' })
  assert.deepEqual((await cli(['stop', 's', '--agent', 'c1'])).stoppedChildren, ['c1'])
  assert.deepEqual(sent('stop'), { sessionId: 's', agentId: 'c1' })
  assert.equal((await cli(['resume', 's', '--steer', '--prompt', 'fix'])).mode, 'steer')
  assert.deepEqual(sent('resume'), { sessionId: 's', mode: 'steer', prompt: 'fix' })
  h.children.length = 0
  h.state.running = false
  const configured = await cli(['configure', 's', '--permission', 'auto', '--interaction-mode', 'desktop', '--no-auto-handoff'])
  assert.equal(configured.permission, 'auto')
  assert.equal(configured.interactionMode, 'desktop')
  assert.equal(configured.autoHandoff, false)
  assert.deepEqual(sent('configure'), { sessionId: 's', permission: 'auto', interactionMode: 'desktop', autoHandoff: false })
  // configure --model/--effort reach the service as model/effort; --effort alone keeps the current model.
  h.state.running = true
  const swapped = await cli(['configure', 's', '--model', 'zai/glm', '--effort', 'max'])
  assert.deepEqual(swapped.selection, { provider: 'zai', model: 'glm', reasoningEffort: 'max' })
  assert.deepEqual(sent('configure'), { sessionId: 's', model: 'zai/glm', effort: 'max' })
  assert.deepEqual((await cli(['configure', 's', '--effort', 'max'])).selection, swapped.selection)
  h.state.running = false
  // progress takes exactly one session ID; --limit and --since-cursor become numbers and --agent maps to agentId.
  h.children.push({ kind: 'child', id: 'kid', parentId: 's', mode: 'continuable', activity: 'running' })
  h.add('turn/start', { turn: 3 })
  const drilled = await cli(['--profile', 'desktop', 'progress', 's', '--limit', '5', '--agent', 'kid', '--since-cursor', '0'])
  assert.equal(drilled.agentId, 'kid')
  assert.deepEqual(drilled.steps, [])
  assert.deepEqual(sent('progress'), { sessionId: 's', limit: 5, agentId: 'kid', sinceCursor: 0 })
  // A value that looks like --profile belongs to --agent instead of the profile scan.
  assert.match(await cli(['progress', 's', '--agent=--profile=web', '--since-cursor=1'], '', 1), /not found/)
  assert.deepEqual(sent('progress'), { sessionId: 's', agentId: '--profile=web', sinceCursor: 1 })
  const listed = await cli(['progress', 's', '--profile=desktop'])
  assert.deepEqual(listed.activeSubagents, [{ agentId: 'kid', mode: 'continuable', state: 'running' }])
  // The root window still carries the earlier finished turn before the new turn start.
  assert.deepEqual(listed.steps.map(s => s.type), ['turn-start', 'assistant', 'turn-end', 'turn-start'])
  assert.equal('profile' in listed, false)
  assert.match(await cli(['progress', 's', '--agent', 'kid', '--profile', 'web'], '', 1), /web.*not running/)
  assert.match(await cli(['progress', 's', '--agent', 'nope'], '', 1), /not found/)
  // Exclusivity, positional and budget checks fail before any request is sent.
  const before = seen.length
  const dispatch = ['dispatch', '--model', task.model, '--prompt', 'go']
  for (const [args, pattern] of [
    [['stop'], /Invalid arguments/], [['stop', 's', 'extra'], /Invalid arguments/],
    [['configure'], /Invalid arguments/], [['configure', 's', 'extra'], /Invalid arguments/],
    [['sessions', 'extra'], /Invalid arguments/],
    [['progress'], /Invalid arguments/], [['progress', 's', 'extra'], /Invalid arguments/],
    [['progress', 's', '--limit', '0'], /Invalid argument: limit/], [['progress', 's', '--limit', '51'], /Invalid argument: limit/],
    [['progress', 's', '--since-cursor', 'abc'], /Invalid argument: sinceCursor/], [['progress', 's', '--since-cursor=-1'], /Invalid argument: sinceCursor/],
    [['progress', 's', '--since-cursor', '-1'], /ambiguous/],
    [['progress', 's', '--agent', ' '], /Invalid argument: agentId/], [['progress', 's', '--permission', 'auto'], /Invalid argument: permission/],
    [['configure', 's', '--model', ''], /Invalid argument: model/], [['configure', 's', '--effort', ' '], /Invalid argument: effort/],
    [['wait', 's', '--until-done', '--timeout-ms', '1000'], /--until-done or --timeout-ms/],
    [[...dispatch, '--wait', '--until-done', '--timeout-ms', '1000'], /--until-done or --timeout-ms/],
    [[...dispatch, '--until-done'], /--until-done requires/],
    [['resume', 's', '--prompt', 'go', '--until-done'], /--until-done requires/],
    [[...dispatch, '--steer'], /--steer requires resume/],
    [['stop', 's', '--steer'], /--steer requires resume/],
    [['status', 's', '--agent', 'c1'], /Invalid argument: agentId/],
    [['status', 's', '--until-done'], /--until-done requires/],
    [[...dispatch, '--auto-handoff', '--no-auto-handoff'], /--auto-handoff or --no-auto-handoff/],
    [['resume', 's', '--prompt', 'go', '--auto-handoff', '--no-auto-handoff'], /--auto-handoff or --no-auto-handoff/],
    [['configure', 's', '--auto-handoff', '--no-auto-handoff'], /--auto-handoff or --no-auto-handoff/],
    [['wait', 's', '--timeout-ms', '0'], /1 to 86400000/], [['wait', 's', '--timeout-ms', '86400001'], /1 to 86400000/],
    [['wait', 's', '--timeout-ms', 'abc'], /1 to 86400000/], [['wait', 's', '--timeout-ms', '1.5'], /1 to 86400000/],
    // An extra option is no longer dropped by the wait slice projection before validation.
    [['wait', 's', '--permission', 'auto'], /Invalid argument: permission/],
  ]) assert.match(await cli(args, '', 1), pattern)
  assert.equal(seen.length, before)
})

test('旧连接配置补齐缺省字段，非法值不回退', () => {
  mkdirSync(join(home, '.dsh/whaleport'), { recursive: true })
  const legacy = { enabled: false, port: 17431, token: 'a'.repeat(64) }
  writeFileSync(connection, JSON.stringify(legacy))
  assert.deepEqual(readConnection(), { ...legacy, active: false, titlePrefixEnabled: true, titlePrefixParts: ['whaleport'], preferencesWritable: false })
  writeFileSync(connection, JSON.stringify({ ...legacy, titlePrefixMode: 'tool' }))
  assert.deepEqual(readConnection(), { ...legacy, active: false, titlePrefixEnabled: true, titlePrefixParts: ['tool'], preferencesWritable: false })
  for (const patch of [{ titlePrefixEnabled: null }, { titlePrefixMode: 'bad' },
    ...[null, [], 'client', ['client', 'bad']].map(titlePrefixParts => ({ titlePrefixParts }))]) {
    writeFileSync(connection, JSON.stringify({ ...legacy, ...patch }))
    assert.throws(readConnection, /Invalid/)
  }
})
test('损坏配置允许轮换修复，卸载时写入失败只记录警告', async (t) => {
  mkdirSync(join(home, '.dsh/whaleport'), { recursive: true })
  writeFileSync(connection, 'invalid')
  const warnings = []
  const entry = service(operations(host().ctx), { warn: (message) => warnings.push(message) })
  t.after(() => entry.dispose())
  await entry.ready
  assert.equal((await entry.update({ action: 'rotate' })).error, null)
  assert.equal(read().enabled, false)
  assert.match(read().token, /^[a-f0-9]{64}$/)
  const free = await reserve()
  const port = free.address().port
  free.close()
  const { url } = await entry.update({ action: 'start', port })
  assert.ok(url)
  rmSync(connection)
  mkdirSync(connection)
  entry.dispose()
  assert.equal(warnings.length, 1)
  await assert.rejects(fetch(url))
})

test('dispatch 工作区歧义经 HTTP、MCP 与 CLI 结构化透传候选，--workspace-id 精确派发且不补 cwd', async t => {
  // 上一用例故意把 connection.json 留作目录，先恢复为可写状态。
  rmSync(connection, { recursive: true, force: true })
  const root = mkdtempSync(join(tmpdir(), 'whale port-ws-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const shared = join(root, 'shared'), orphan = join(root, 'orphan')
  mkdirSync(join(shared, 'nested'), { recursive: true })
  mkdirSync(orphan, { recursive: true })
  // w0 以当前目录为主目录（CLI 默认 --cwd 命中），w1 与 w2 共享 shared，无工作区覆盖 orphan。
  const h = environmentHost([process.cwd(), shared, shared])
  h.ctx.sessionController.create = () => ({ sessionId: 's' })
  const api = operations(h.ctx, { poll: 5, grace: 10 })
  const seen = []
  const original = api.dispatch
  t.mock.method(api, 'dispatch', function (...args) {
    seen.push(args[0])
    return original.apply(this, args)
  })
  const entry = service(api)
  t.after(() => entry.dispose())
  await entry.ready
  const { port } = await entry.update({ action: 'random' })
  await entry.update({ action: 'start', port })
  const url = 'http://127.0.0.1:' + port
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + read().token }
  const post = (name, body) => fetch(url + '/v1/' + name, { method: 'POST', headers, body: JSON.stringify(body) })
  const go = { model: task.model, prompt: 'go' }
  const ambiguous = { ...go, cwd: shared }
  const uncovered = 'No DSH workspace covers this path. Register the directory in DSH or run workspaces to inspect available workspaces.'
  const mismatch = 'Multiple DSH workspaces share this main directory. Retry with workspaceId.'
  const candidates = [['w1', 'main-exact'], ['w2', 'main-exact']]
  // HTTP 400 附带全部候选；无候选时只有 error。
  const body = await (await post('dispatch', ambiguous)).json()
  assert.match(body.error, /Multiple DSH workspaces share this main directory\. Retry with workspaceId\./)
  assert.deepEqual(body.workspaces.map(w => [w.workspaceId, w.match, w.matchedDirectory]), candidates.map(([id, match]) => [id, match, realpathSync(shared)]))
  assert.deepEqual(await (await post('dispatch', { ...go, cwd: orphan })).json(), { error: uncovered })
  // MCP 返回单份 JSON，候选不重复出现在文本中。
  const client = new Client({ name: 'test', version: '1' })
  t.after(() => client.close())
  await client.connect(new StreamableHTTPClientTransport(new URL(url + '/mcp'), { requestInit: { headers } }))
  const res = await client.callTool({ name: 'dispatch', arguments: ambiguous })
  assert.equal(res.isError, true)
  assert.equal(res.content.length, 1)
  const payload = JSON.parse(res.content[0].text)
  assert.match(payload.error, /Multiple DSH workspaces share this main directory\. Retry with workspaceId\./)
  assert.deepEqual(payload.workspaces.map(w => w.workspaceId), ['w1', 'w2'])
  const plain = await client.callTool({ name: 'dispatch', arguments: { ...go, cwd: orphan } })
  assert.equal(plain.isError, true)
  assert.equal(plain.content[0].text, uncovered)
  // CLI：--workspace-id 精确派发且不自动补 cwd；与 --cwd 同传在发送前拒绝；默认仍用当前目录。
  const pinned = await cli(['dispatch', '--model', task.model, '--prompt', 'go', '--workspace-id', 'w1'])
  assert.equal(pinned.workspaceId, 'w1')
  assert.deepEqual(seen.at(-1), { ...go, workspaceId: 'w1' })
  const before = seen.length
  assert.match(await cli(['dispatch', '--model', task.model, '--prompt', 'go', '--workspace-id', 'w1', '--cwd', '.'], '', 1), /exactly one of cwd and workspaceId/)
  assert.equal(seen.length, before)
  assert.equal((await cli(['dispatch', '--model', task.model, '--prompt', 'go'])).workspaceId, 'w0')
  assert.equal(seen.at(-1).cwd, process.cwd())
  // 歧义失败：stderr 第一行为错误、第二行为候选 JSON，退出码 1；无候选时只有一行。
  const lines = (await cli(['dispatch', '--model', task.model, '--prompt', 'go', '--cwd', shared], '', 1)).trimEnd().split('\n')
  assert.equal(lines.length, 2)
  assert.equal(lines[0], 'whaleport: ' + mismatch)
  assert.deepEqual(JSON.parse(lines[1]).map(w => [w.workspaceId, w.match]), candidates)
  assert.equal((await cli(['dispatch', '--model', task.model, '--prompt', 'go', '--cwd', orphan], '', 1)).trimEnd().split('\n').length, 1)
  assert.match(await cli(['dispatch', '--model', task.model, '--prompt', 'go', '--workspace-id', 'nope'], '', 1), /^whaleport: Unknown DSH workspaceId\.$/m)
})

test('CLI 帮助说明 --workspace-id 与 --cwd 互斥且不含汉字', () => {
  const help = execFileSync(process.execPath, [executable, '--help'], { encoding: 'utf8' })
  assert.match(help, /--cwd DIR \| --workspace-id ID/)
  assert.match(help, /sessions \[--cwd DIR \| --workspace-id ID\]/)
  assert.match(help, /mutually exclusive/)
  assert.doesNotMatch(help, /\p{Script=Han}/u)
})

test('sessions 经 HTTP、MCP 与 CLI 透传 workspaceId，未知路由返回 404，CLI 拒绝超过 1 MiB 的 stdin', async (t) => {
  const shared = process.cwd()
  const h = environmentHost([
    { id: 'ws-a', title: 'Alpha', path: shared, sessionIds: ['s-a'] },
    { id: 'ws-b', title: 'Beta', path: shared, sessionIds: ['s-b'] },
  ])
  h.items.push(
    { sessionId: 's-a', cwd: shared, running: false, updatedAt: 2, projections: { values: { title: 'A' } } },
    { sessionId: 's-b', cwd: shared, running: false, updatedAt: 1, projections: { values: { title: 'B' } } },
  )
  const api = operations(h.ctx)
  let requests = 0
  const wrapped = {
    ...api,
    dispatch: (...args) => { requests++; return api.dispatch(...args) },
    respond: (...args) => { requests++; return api.respond(...args) },
  }
  const entry = service(wrapped)
  t.after(() => entry.dispose())
  await entry.ready
  const { port } = await entry.update({ action: 'random' })
  await entry.update({ action: 'start', port })
  const url = 'http://127.0.0.1:' + port
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + read().token }
  const post = (path, body) => fetch(url + path, { method: 'POST', headers, body: JSON.stringify(body) })

  // 未知路由返回 404 且不读取请求体，已知操作参数错误仍返回 400。
  for (const path of ['/v1/unknown', '/unknown', '/v1/']) {
    const res = await post(path, {})
    assert.equal(res.status, 404, path)
    assert.deepEqual(await res.json(), { error: 'Unknown operation.' })
  }
  const largeUnknown = await post('/v1/unknown', { pad: 'x'.repeat(2 * 1024 * 1024) })
  assert.equal(largeUnknown.status, 404)
  assert.deepEqual(await largeUnknown.json(), { error: 'Unknown operation.' })
  const invalid = await post('/v1/sessions', { cwd: shared, workspaceId: 'ws-a' })
  assert.equal(invalid.status, 400)
  assert.match((await invalid.json()).error, /at most one of cwd and workspaceId/)

  // HTTP /v1/sessions 按 workspaceId 筛选并返回 workspaceId。
  const listed = await post('/v1/sessions', { workspaceId: 'ws-b' })
  assert.equal(listed.status, 200)
  assert.deepEqual((await listed.json()).sessions.map((s) => [s.sessionId, s.workspaceId]), [['s-b', 'ws-b']])

  // MCP 透传 workspaceId 与互斥报错。
  const client = new Client({ name: 'test', version: '1' })
  t.after(() => client.close())
  await client.connect(new StreamableHTTPClientTransport(new URL(url + '/mcp'), { requestInit: { headers } }))
  const ok = await client.callTool({ name: 'sessions', arguments: { workspaceId: 'ws-a' } })
  assert.equal(ok.isError, undefined)
  assert.deepEqual(JSON.parse(ok.content[0].text).sessions.map((s) => [s.sessionId, s.workspaceId]), [['s-a', 'ws-a']])
  const bad = await client.callTool({ name: 'sessions', arguments: { cwd: shared, workspaceId: 'ws-a' } })
  assert.equal(bad.isError, true)
  assert.match(bad.content[0].text, /at most one of cwd and workspaceId/)

  // CLI sessions --workspace-id 与互斥校验。
  const cliOk = await cli(['sessions', '--workspace-id', 'ws-b'])
  assert.deepEqual(cliOk.sessions.map((s) => [s.sessionId, s.workspaceId]), [['s-b', 'ws-b']])
  assert.match(await cli(['sessions', '--cwd', '.', '--workspace-id', 'ws-b'], '', 1), /at most one of cwd and workspaceId/)

  // CLI stdin 超过 1 MiB 提前拒绝且不发 HTTP 请求。
  const oversized = 'x'.repeat(1024 * 1024 + 1)
  assert.match(await cli(['dispatch', '--model', task.model], oversized, 1), /Input on stdin exceeds 1 MiB\./)
  assert.match(await cli(['respond', 's-a', '--stdin'], oversized, 1), /Input on stdin exceeds 1 MiB\./)
  assert.equal(requests, 0)
})

test('HTTP 安全边界与早错路径稳定返回 JSON 错误', async (t) => {
  const api = {
    models: async () => [],
    workspaces: async () => [],
    permissions: async () => ({ available: false, defaultPreset: null, options: [] }),
    sessions: async () => ({ sessions: [] }),
    dispatch: async () => ({}),
    resume: async () => ({}),
    respond: async () => ({}),
    status: async () => ({}),
    wait: async () => ({}),
    result: async () => ({}),
    progress: async () => ({}),
    stop: async () => ({}),
    configure: async () => ({}),
    releaseInteractions() {},
  }
  const entry = service(api)
  t.after(() => entry.dispose())
  await entry.ready
  const { port } = await entry.update({ action: 'random' })
  await entry.update({ action: 'start', port })
  const token = read().token
  const sendRaw = ({ method = 'POST', path = '/v1/sessions', headers = {}, body = '{}' }) =>
    new Promise((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, method, path, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...headers } }, (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, headers: res.headers, json: JSON.parse(Buffer.concat(chunks).toString()) })
          } catch (e) {
            reject(e)
          }
        })
      })
      req.on('error', reject)
      if (body !== null) req.end(body)
      else req.end()
    })

  // 1. 错误 Host（带 body）稳定返回 403 JSON。
  const badHost = await sendRaw({ headers: { Host: 'localhost:' + port }, body: '{}' })
  assert.equal(badHost.status, 403)
  assert.deepEqual(badHost.json, { error: 'Only local non-browser requests are supported.' })

  // 2. 非 POST 返回 405 JSON。
  const badMethod = await sendRaw({ method: 'GET', path: '/v1/models', body: null })
  assert.equal(badMethod.status, 405)
  assert.deepEqual(badMethod.json, { error: 'Expected POST.' })

  // 3. 读 body 过程中轮换 token，读完后二次校验返回 401 JSON。
  const rotatedRes = await new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, method: 'POST', path: '/v1/sessions', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token } },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString()) }))
      },
    )
    req.on('error', reject)
    req.flushHeaders()
    req.write('{', () => {
      setTimeout(async () => {
        try {
          await entry.update({ action: 'rotate' })
          req.end('}')
        } catch (e) {
          req.destroy(e)
          reject(e)
        }
      }, 50)
    })
  })
  assert.equal(rotatedRes.status, 401)
  assert.deepEqual(rotatedRes.json, { error: 'Token expired.' })

  // 4. 已知路由发送 1.5 MiB 请求体（连续 3 次）稳定返回 400 JSON 而非 EPIPE/ECONNRESET。
  const nextToken = read().token
  const huge = JSON.stringify({ pad: 'x'.repeat(Math.ceil(1.5 * 1024 * 1024)) })
  for (let i = 0; i < 3; i++) {
    const started = Date.now()
    const res = await sendRaw({ headers: { Authorization: 'Bearer ' + nextToken }, body: huge })
    const elapsed = Date.now() - started
    assert.equal(res.status, 400)
    assert.equal(res.headers.connection, 'close')
    assert.ok(elapsed < 900, 'expected fast 400 after draining, got ' + elapsed + 'ms')
    assert.deepEqual(res.json, { error: 'The request exceeds 1 MiB.' })
  }
})

test('preferences 经 CLI、HTTP、MCP 与设置页共享一致，开关关闭时拒绝四种外部路径并保留设置页写入', async t => {
  const prefFile = join(home, '.dsh', 'whaleport', 'preferences.md')
  const h = titleHost()
  const desktop = service(operations(h.ctx), console, { profile: 'desktop', preferencesFile: prefFile })
  const web = service(operations(h.ctx), console, { profile: 'web', preferencesFile: prefFile })
  t.after(() => {
    desktop.dispose()
    web.dispose()
    rmSync(join(home, '.dsh'), { recursive: true, force: true })
  })
  await desktop.ready
  await web.ready
  const readProfile = (p) => JSON.parse(readFileSync(join(home, '.dsh', 'whaleport', p === 'desktop' ? 'connection.json' : `connection.${p}.json`), 'utf8'))
  const dConf = readProfile('desktop')
  const wConf = readProfile('web')
  const post = (port, token, name, body, source = 'http') =>
    fetch('http://127.0.0.1:' + port + '/v1/' + name, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-WhalePort-Source': source },
      body: JSON.stringify(body),
    })

  // 默认关闭外部写入：HTTP / MCP HTTP / MCP stdio / CLI 均被拒绝且错误信息带 profile
  const dRead0 = await (await post(dConf.port, dConf.token, 'preferences', {})).json()
  assert.deepEqual(dRead0, { content: '', version: null, editable: false, profile: 'desktop' })
  const deniedHttp = await post(dConf.port, dConf.token, 'setPreferences', { content: 'hi', expectedVersion: null })
  assert.equal(deniedHttp.status, 400)
  assert.match((await deniedHttp.json()).error, /disabled in WhalePort settings \(desktop\)/)
  const deniedCliErr = await cli(['--profile', 'desktop', 'preferences', '--set', '--content', 'hi'], '', 1)
  assert.match(deniedCliErr, /desktop/)

  // CLI 防误清空保护
  const blankSetErr = await cli(['--profile', 'desktop', 'preferences', '--set'], '   \n  ', 1)
  assert.match(blankSetErr, /--clear/)
  const clearNoVerErr = await cli(['--profile', 'desktop', 'preferences', '--clear'], '', 1)
  assert.match(clearNoVerErr, /--expected-version/)
  await cli(['--profile', 'desktop', 'preferences', '--expected-version', '0123456789abcdef'], '', 1)

  // 设置页始终可写（不受外部写入开关影响）
  const viaSettings = await desktop.update({ action: 'savePreferences', content: 'from settings', expectedVersion: null })
  assert.equal(viaSettings.preferences.content, 'from settings')
  const v1 = viaSettings.preferences.version

  // 仅开启 desktop 外部写入：web 仍保持关闭
  await desktop.update({ action: 'preferencesWritable', preferencesWritable: true })
  assert.equal((await (await post(wConf.port, wConf.token, 'preferences', {})).json()).editable, false)
  const deniedWeb = await post(wConf.port, wConf.token, 'setPreferences', { content: 'bad', expectedVersion: v1 })
  assert.equal(deniedWeb.status, 400)
  assert.match((await deniedWeb.json()).error, /disabled in WhalePort settings \(web\)/)

  // 开启 web 外部写入后，验证 CLI 写入 → HTTP 读取 → MCP 修改一致，以及双实例并发写只有一个成功
  await web.update({ action: 'preferencesWritable', preferencesWritable: true })
  const cliWrite = await cli(['--profile', 'desktop', 'preferences', '--set', '--expected-version', v1], 'from cli\r\nline 2')
  const v2 = cliWrite.version
  assert.equal((await (await post(wConf.port, wConf.token, 'preferences', {})).json()).content, 'from cli\nline 2')

  const mcpClient = new Client({ name: 'test', version: '1' })
  await mcpClient.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${dConf.port}/mcp`), {
    requestInit: { headers: { Authorization: 'Bearer ' + dConf.token } },
  }))
  try {
    const mcpRes = await mcpClient.callTool({ name: 'setPreferences', arguments: { content: 'from mcp', expectedVersion: v2 } })
    assert.ok(!mcpRes.isError, mcpRes.content[0].text)
    const v3 = JSON.parse(mcpRes.content[0].text).version
    // Desktop 与 Web 同版本并发写入，只有一个成功
    const [r1, r2] = await Promise.all([
      post(dConf.port, dConf.token, 'setPreferences', { content: 'race-d', expectedVersion: v3 }),
      post(wConf.port, wConf.token, 'setPreferences', { content: 'race-w', expectedVersion: v3 }),
    ])
    assert.deepEqual([r1.status, r2.status].sort(), [200, 400])
  } finally {
    await mcpClient.close()
  }

  // 再关闭 desktop 外部写入，验证 MCP HTTP 与 MCP stdio 均被拒
  await desktop.update({ action: 'preferencesWritable', preferencesWritable: false })
  const latest = await (await post(dConf.port, dConf.token, 'preferences', {})).json()
  for (const transport of [
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${dConf.port}/mcp`), {
      requestInit: { headers: { Authorization: 'Bearer ' + dConf.token } },
    }),
    new StdioClientTransport({
      command: process.execPath, args: [executable, 'mcp', '--profile', 'desktop'], env: { [homeVariable]: home },
    }),
  ]) {
    const client = new Client({ name: 'test', version: '1' })
    await client.connect(transport)
    try {
      const denied = await client.callTool({ name: 'setPreferences', arguments: { content: 'no', expectedVersion: latest.version } })
      assert.equal(denied.isError, true)
      assert.match(denied.content[0].text, /disabled in WhalePort settings \(desktop\)/)
    } finally {
      await client.close()
    }
  }
})
