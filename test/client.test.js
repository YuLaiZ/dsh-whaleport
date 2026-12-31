import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'

const { window } = new JSDOM('<main></main>')
const { document } = window
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')
let Settings, localeChanged
const registeredSlots = []
const language = (active) =>
  act(async () => {
    localeChanged({ active })
    document.documentElement.lang = active === 'zh' ? 'zh-CN' : active
  })
window.__ModuleLoader__ = {
  load({ id, factory }) {
    assert.equal(id, '@yulaiz/dsh-whaleport')
    factory((name) => {
      assert.equal(name, 'react')
      return React
    }).apply({
      on(event, handler) {
        assert.equal(event, 'locale/change')
        localeChanged = handler
      },
      slots: {
        inject(injectName, register) {
          const prevLen = registeredSlots.length
          register()
          for (let i = prevLen; i < registeredSlots.length; i++) {
            registeredSlots[i].injectName = injectName
          }
        },
        register(slot, component) {
          registeredSlots.push({ injectName: null, slot, component })
          if (slot.name === 'plugins.bundle.config') Settings = component
        },
      },
    })
  },
}
await import('../src/client.js')

const exe = "/DSH Plugin/Fish's/bin/whaleport.mjs"
const nodePath = "/DSH Runtime/Fish's & Node/bin/node"
const quoted = "'/DSH Runtime/Fish'\\''s & Node/bin/node' '/DSH Plugin/Fish'\\''s/bin/whaleport.mjs'"
const secret = 'test-only-secret'
const page = () => document.body.textContent
const prefixHelp = 'Order: WPort → Client → Method. Preview: [WPort] Task. When Client is selected, new sessions and explicit title updates require a short client name.'
function assertEnglishPage() {
  const card = document.querySelector('button[role=switch]').closest('section')
  assert.equal(card.querySelector('.wp-note').textContent, prefixHelp)
  assert.doesNotMatch(page(), /\p{Script=Han}/u)
}
let scope = 'main'
const button = (label) => [...document.querySelectorAll(scope + ' button')].find((b) => b.textContent === label)
const switchTab = async (id) => {
  scope = 'main'
  const tab = document.querySelector('#wp-tab-' + id)
  if (tab.getAttribute('aria-selected') !== 'true') await act(async () => tab.click())
}
const componentTab = id => switchTab(id.split('-').at(-1))
const transportButtons = () => [...document.querySelectorAll('[role=tabpanel] button')]
  .filter(b => !b.closest('[data-component]') && !b.hasAttribute('aria-pressed'))
  .map(b => b.textContent)
const click = (label) => act(async () => button(label).click())
const edit = (value) =>
  act(async () => {
    const input = document.querySelector('input[type=number]')
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })

async function mount(t, options = {}, locale = 'zh-CN') {
  scope = 'main'
  document.documentElement.lang = locale
  const state = {
    enabled: true,
    port: 17431,
    url: 'http://127.0.0.1:17431',
    error: null,
    connection: '/User Name/connection.json',
    nodePath,
    links: ['cli', 'whaleport-cli', 'whaleport-mcp', 'whaleport-http'].map((id) => ({
      id,
      source: id === 'cli' ? exe : '/Plugin Dir/' + id,
      target: '/User Name/' + id,
      state: 'missing',
    })),
    ...options,
  }
  const requests = []
  const clipboard = { writeText: t.mock.fn(async () => {}) }
  Object.defineProperty(window.navigator, 'clipboard', { value: clipboard, configurable: true })
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/whaleport/settings')
    assert.equal(init.method, 'POST')
    const body = JSON.parse(init.body)
    requests.push(body)
    const { action, id, port } = body
    if (action === 'titlePrefix') {
      if (state.rejectPrefix) return Response.json({ error: 'Invalid title prefix settings.' }, { status: 400 })
      Object.assign(state, { titlePrefixEnabled: body.titlePrefixEnabled, titlePrefixParts: body.titlePrefixParts })
    }
    if (action === 'random') return Response.json({ port: 42001 })
    if (action === 'start') {
      if (port === 9999) return Response.json({ error: 'listen EADDRINUSE', code: 'EADDRINUSE' }, { status: 409 })
      Object.assign(state, { enabled: true, port, url: 'http://127.0.0.1:' + port, error: null })
    }
    if (action === 'stop') Object.assign(state, { enabled: false, url: null })
    if (action === 'uninstall') state.links.find((l) => l.id === id).state = 'missing'
    if (action === 'install') state.links.find((l) => l.id === id).state = 'linked'
    if (typeof state.onAction === 'function') {
      try {
        if (state.onAction(action, body, state)) return Response.json(state)
      } catch (e) {
        return Response.json({ error: e.message }, { status: 400 })
      }
    }
    return Response.json(action === 'token' ? { ...state, token: secret } : state)
  })
  const root = createRoot(document.querySelector('main'))
  t.after(() => act(async () => root.unmount()))
  await act(async () => root.render(React.createElement(Settings)))
  assert.deepEqual(requests, [{ action: 'status' }])
  return { state, requests, clipboard, copied: () => clipboard.writeText.mock.calls.at(-1).arguments[0] }
}

test('端口先编辑再应用，地址跟随运行结果，停止后禁用 HTTP 接入', async (t) => {
  const { requests } = await mount(t)
  await edit('65536')
  assert.ok(button('应用').disabled)
  await edit('9999')
  await click('应用')
  assert.match(page(), /9999 已被占用.*17431/)
  assert.match(page(), /17431\/mcp/)
  await edit('15000')
  await click('应用')
  assert.deepEqual(requests.at(-1), { action: 'start', port: 15000 })
  assert.match(page(), /15000\/v1/)
  assert.match(page(), /停止服务后，正在执行的任务会继续运行，审批和提问由当前实例的 DSH 界面处理。/)
  await click('停止服务')
  await switchTab('mcp')
  scope = '[role=tabpanel]'
  await click('Streamable HTTP')
  assert.doesNotMatch(page(), /127\.0\.0\.1/)
  assert.ok(button('复制配置').disabled)
  assert.deepEqual(transportButtons(), ['复制配置'])
  scope = 'main'
  await click('启动服务')
  assert.match(page(), /15000\/mcp/)
})

test('启动失败不显示配置端口为实际地址，支持取消自启和重试', async (t) => {
  const { requests } = await mount(t, { url: null, error: '监听失败' })
  assert.match(page(), /监听失败/)
  assert.doesNotMatch(page(), /127\.0\.0\.1/)
  assert.equal(button('停止服务'), undefined)
  assert.ok(button('取消自启'))
  await click('取消自启')
  assert.deepEqual(requests.at(-1), { action: 'stop' })
  assert.equal(button('取消自启'), undefined)
  scope = 'main'
  await click('启动服务')
  assert.match(page(), /17431\/mcp/)
})

test('目标路径默认可见，安装和卸载均需轻量确认且不隐藏折叠区，冲突时隐藏手动命令并支持 AI 排查', async (t) => {
  const { requests, state, copied } = await mount(t)
  assert.equal(document.querySelectorAll('input[type=checkbox]').length, 0)
  for (const { id, source, target } of state.links) {
    await componentTab(id)
    scope = '[data-component="' + id + '"]'
    const component = document.querySelector(scope)
    assert.doesNotMatch(component.textContent, /未安装/)
    const installBtn = button('安装')
    assert.ok(installBtn.classList.contains('wp-primary'))
    assert.equal(installBtn.getAttribute('aria-label'), '安装 ' + ({ cli: 'CLI', 'whaleport-cli': 'CLI Skill', 'whaleport-mcp': 'MCP Skill', 'whaleport-http': 'HTTP API Skill' })[id])
    const codes = [...component.querySelectorAll('code')]
    assert.ok(codes.some((c) => c.textContent === target && !c.closest('details')))
    const other = button('复制安装命令').closest('details')
    assert.equal(other.open, false)
    assert.equal(other.querySelector('summary').textContent, '其他安装方式')
    assert.equal(button('复制给 AI').closest('details'), other)
    assert.equal(installBtn.closest('details'), null)
    await act(async () => other.querySelector('summary').click())
    assert.ok(other.open)
    assert.match(other.textContent, /手动安装：在终端运行命令.*AI 代装：/)
    assert.match(other.textContent, /通过手动或 AI 代装完成后.*刷新.*仅检测上方安装位置/)
    await click('复制安装命令')
    assert.equal(
      copied(),
      id === 'cli'
        ? quoted + ' install cli'
        : `mkdir -p '/User Name' && ln -s '${source}' '${target}'`,
    )
    await click('复制给 AI')
    assert.ok(copied().includes(target))
    if (id === 'cli') {
      assert.ok(copied().includes(quoted + ' install cli'))
      assert.match(copied(), /连接 DSH/)
      assert.doesNotMatch(copied(), /请勿|软链接|系统 Node/)
      assert.doesNotMatch(copied(), /whaleport-cli|whaleport-mcp/)
    } else {
      assert.ok(copied().includes(source))
    }
    if (id !== 'cli') {
      assert.match(copied(), /支持共享目录.*直接.*仅在不支持共享目录时.*问我.*确认后/)
      assert.ok(!copied().includes(exe))
      assert.doesNotMatch(copied(), /连接文件|令牌|connection\.json/)
    }
    await click('安装')
    assert.ok(button('取消') && button('确认安装'))
    assert.ok(component.querySelector('details'))
    assert.match(component.textContent, id === 'cli' ? /将写入上面的命令文件/ : /将在上述位置创建 Skill 链接/)
    await click('取消')
  }
  assert.equal(requests.length, 1)
  await switchTab('cli')
  scope = '[data-component="cli"]'
  await click('安装')
  await click('确认安装')
  assert.deepEqual(requests.at(-1), { action: 'install', id: 'cli' })
  assert.match(document.querySelector(scope).textContent, /✓ 安装成功/)
  assert.ok(!button('卸载').classList.contains('wp-primary'))
  assert.match(document.querySelector('[data-component="cli"] details summary').textContent, /手动重装或检查连接/)
  for (const link of state.links.slice(1)) link.state = 'conflict'
  scope = 'main'
  await click('刷新')
  assert.match(document.querySelector('[data-component="cli"]').textContent, /● 已安装/)
  for (const {id, source} of state.links.slice(1)) {
    await componentTab(id)
    scope = '[data-component="' + id + '"]'
    assert.match(document.querySelector(scope).textContent, /路径冲突/)
    assert.ok(button('安装').disabled)
    assert.equal(button('复制安装命令'), undefined)
    assert.match(document.querySelector(scope + ' details summary').textContent, /排查路径冲突/)
    await click('复制给 AI')
    assert.match(copied(), /冲突.*仅在不支持共享目录时.*问我.*确认后/)
    assert.ok(copied().includes(source))
  }
})

test('令牌仅在明确复制时写入剪贴板，轮换需确认，MCP 配置与指令按所选方式生成', async (t) => {
  const { copied, requests, clipboard } = await mount(t)
  scope = 'main'
  await click('复制令牌')
  assert.equal(copied(), secret)
  assert.ok(!page().includes(secret))
  scope = 'main'
  await click('重新生成')
  await click('取消')
  assert.equal(requests.length, 2)
  scope = 'main'
  await click('重新生成')
  scope = 'main'
  await click('确认重新生成')
  assert.deepEqual(requests.at(-1), { action: 'rotate' })
  await switchTab('mcp')
  scope = '[role=tabpanel]'
  await click('stdio')
  await click('复制配置')
  assert.deepEqual(JSON.parse(copied()).mcpServers.whaleport, { command: nodePath, args: [exe, 'mcp', '--profile', 'desktop'] })
  await click('复制给 AI')
  assert.ok(copied().includes(exe))
  assert.doesNotMatch(copied(), /whaleport-mcp|whaleport-cli/)
  scope = '[data-component="whaleport-mcp"]'
  await click('复制安装命令')
  assert.equal(copied(), "mkdir -p '/User Name' && ln -s '/Plugin Dir/whaleport-mcp' '/User Name/whaleport-mcp'")
  await switchTab('mcp')
  scope = '[role=tabpanel]'
  await click('Streamable HTTP')
  await click('复制配置')
  assert.equal(JSON.parse(copied()).mcpServers.whaleport.url, 'http://127.0.0.1:17431/mcp')
  assert.deepEqual(transportButtons(), ['复制配置'])
  const sensitive = clipboard.writeText.mock.calls.slice(1).filter(call => call.arguments[0].includes(secret))
  assert.equal(sensitive.length, 1)
  assert.equal(JSON.parse(sensitive[0].arguments[0]).mcpServers.whaleport.headers.Authorization, 'Bearer ' + secret)
  assert.ok(!page().includes(secret))
  clipboard.writeText.mock.mockImplementation(async () => {
    throw Error('denied')
  })
  scope = 'main'
  await click('复制令牌')
  assert.match(page(), /复制失败/)
  assert.ok(!page().includes(secret))
})

test('安装失败后重新检查链接状态，保留用户正在编辑的端口', async (t) => {
  const { requests, state, copied } = await mount(t)
  await edit('13789')
  await switchTab('mcp')
  state.links[2].state = 'conflict'
  globalThis.fetch.mock.mockImplementationOnce(async (_, init) => {
    assert.deepEqual(JSON.parse(init.body), { action: 'install', id: 'whaleport-mcp' })
    return Response.json({ error: '无法创建软链接' }, { status: 400 })
  })
  scope = '[data-component="whaleport-mcp"]'
  await click('安装')
  await click('确认安装')
  assert.equal(requests.length, 2)
  assert.equal(requests.at(-1).action, 'status')
  assert.ok(button('安装').disabled)
  assert.match(page(), /无法创建软链接/)
  assert.equal(document.querySelector('input[type=number]').value, '13789')
  await switchTab('mcp')
  scope = '[role=tabpanel]'
  await click('Streamable HTTP')
  await click('复制配置')
  assert.equal(JSON.parse(copied()).mcpServers.whaleport.url, 'http://127.0.0.1:17431/mcp')
  assert.deepEqual(transportButtons(), ['复制配置'])
})

test('英文导航、各组件 AI 指令和配置遵守软链接与令牌边界', async (t) => {
  const { copied, clipboard } = await mount(t, {}, 'en')
  assert.match(page(), /Running/)
  scope = 'main'
  await click('Copy token')
  assert.equal(copied(), secret)
  await click('Copy instructions for AI')
  assert.ok(copied().includes(quoted + ' install cli'))
  assert.match(copied(), /connects to DSH/)
  assert.doesNotMatch(copied(), /symlink|system Node/)
  assert.doesNotMatch(copied(), /whaleport-cli|whaleport-mcp/)
  for (const id of ['whaleport-cli','whaleport-mcp', 'whaleport-http']) {
    await componentTab(id)
    scope = '[data-component="' + id + '"]'
    await click('Copy instructions for AI')
    assert.match(copied(), /symlink/)
    assert.match(copied(), /supports the shared directory.*use.*Only if.*unsupported.*ask me.*confirm/i)
    assert.ok(copied().includes('/Plugin Dir/' + id))
    assert.ok(!copied().includes(exe))
  }
  await switchTab('mcp')
  scope = '[role=tabpanel]'
  await click('stdio')
  await click('Copy instructions for AI')
  assertEnglishPage()
  assert.doesNotMatch(copied(), /[\p{Script=Han}]/u)
  assert.doesNotMatch(copied(), /whaleport-cli|whaleport-mcp/)
  assert.ok(copied().includes(exe))
  assert.match(copied(), /stdio/)
  assert.match(copied(), /Add an MCP server named "whaleport"/)
  assert.match(copied(), /restart or reload.*already loaded in this session.*verify that the MCP tools are available/)
  await click('Copy configuration')
  assert.deepEqual(JSON.parse(copied()).mcpServers.whaleport, { command: nodePath, args: [exe, 'mcp', '--profile', 'desktop'] })
  await click('Streamable HTTP')
  assert.deepEqual(transportButtons(), ['Copy configuration'])
  await click('Copy configuration')
  assert.equal(JSON.parse(copied()).mcpServers.whaleport.headers.Authorization, 'Bearer ' + secret)
  const sensitive = clipboard.writeText.mock.calls.slice(1).filter(call => call.arguments[0].includes(secret))
  assert.equal(sensitive.length, 1)
  assert.equal(JSON.parse(sensitive[0].arguments[0]).mcpServers.whaleport.headers.Authorization, 'Bearer ' + secret)
  assert.ok(!page().includes(secret))
})

test('切换语言更新提示和指令，保留草稿与选项，不重新请求', async (t) => {
  const { requests, copied } = await mount(t)
  await edit('12345')
  await switchTab('mcp')
  scope = '[role=tabpanel]'
  await click('stdio')
  await click('复制给 AI')
  scope = 'main'
  await click('重新生成')
  await language('en')
  assert.equal(requests.length, 1)
  assert.equal(document.querySelector('input[type=number]').value, '12345')
  assert.match(page(), /AI instructions copied/)
  assert.match(page(), /immediately/)
  assert.ok(page().includes('Stopping the service lets running tasks continue. Approvals and questions will be handled in the DSH interface for this instance.'))
  assertEnglishPage()
  await switchTab('mcp')
  scope = '[role=tabpanel]'
  await click('Copy instructions for AI')
  assert.match(copied(), /restart or reload/)
  assert.doesNotMatch(copied(), /whaleport-mcp/)
  await language('zh')
  assert.match(page(), /已复制 AI 指令/)
  await click('复制给 AI')
  assert.match(copied(), /名为「whaleport」的 MCP 服务/)
  assert.match(copied(), /重启或重载.*提示我.*当前会话已加载.*验证 MCP 工具是否可用/)
  scope = 'main'
  assert.equal(button('复制地址').getAttribute('aria-label'), '复制 HTTP API 地址')
  const mcpCopyBtn = [...document.querySelectorAll('main button')].find(b => b.getAttribute('aria-label')?.includes('MCP'))
  assert.equal(mcpCopyBtn.getAttribute('aria-label'), '复制 MCP 地址')
  await click('确认重新生成')
  await language('en')
  assert.match(page(), /reconnect/)
  assert.equal(button('Copy address').getAttribute('aria-label'), 'Copy HTTP API address')
  const mcpCopyBtnEn = [...document.querySelectorAll('main button')].find(b => b.getAttribute('aria-label')?.includes('MCP'))
  assert.equal(mcpCopyBtnEn.getAttribute('aria-label'), 'Copy MCP address')
})

test('设置冲突消息随语言更新，系统错误保留原文，复制失败不暴露令牌', async (t) => {
  const { state, clipboard } = await mount(t, { url: null, error: 'listen EADDRINUSE' }, 'en-US')
  state.links[0].state = 'conflict'
  globalThis.fetch.mock.mockImplementationOnce(async () =>
    Response.json({ error: 'The target already exists or cannot be checked. Inspect /User Name/cli' }, { status: 400 }),
  )
  scope = '[data-component="cli"]'
  await click('Install')
  await click('Confirm install')
  assert.match(page(), /listen EADDRINUSE/)
  assert.match(page(), /already exists.*\/User Name\/cli/)
  assertEnglishPage()
  await language('zh')
  assert.match(page(), /目标已存在或无法检查/)
  await language('en')
  clipboard.writeText.mock.mockImplementation(async () => {
    throw Error(secret)
  })
  scope = 'main'
  await click('Copy token')
  assert.match(page(), /clipboard permissions/)
  assert.ok(!page().includes(secret))
})

test('plugins.bundle.config 注册契约', () => {
  assert.equal(registeredSlots.length, 1)
  const [{ injectName, slot, component }] = registeredSlots
  assert.equal(injectName, 'plugins.bundle.config')
  assert.equal(slot.name, 'plugins.bundle.config')
  assert.equal(slot.key, '@yulaiz/dsh-whaleport')
  assert.equal(component({ view: 'summary' }), null)
  assert.ok(React.isValidElement(component({ view: 'page' })))
  assert.ok(React.isValidElement(component()))
})

test('client.js 可在同一全局上下文中重复加载执行', () => {
  const source = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')
  const sandbox = vm.createContext({ window: { __ModuleLoader__: { load() {} } } })
  assert.doesNotThrow(() => {
    vm.runInContext(source, sandbox)
    vm.runInContext(source, sandbox)
  })
})
test('无效端口只显示校验提示，回车应用新端口，非 JSON 网关响应显示本地化错误', async (t) => {
  const { requests } = await mount(t)
  await edit('')
  assert.match(page(), /65535/)
  assert.doesNotMatch(page(), /尚未应用/)
  await edit('17555')
  await act(async () => document.querySelector('input').dispatchEvent(
    new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
  ))
  assert.deepEqual(requests.at(-1), { action: 'start', port: 17555 })
  fetch.mock.mockImplementationOnce(async () => new Response('<html>', { status: 502 }))
  await click('刷新')
  assert.match(page(), /无法读取服务设置/)
  assert.doesNotMatch(page(), /html/)
})

test('随机端口只填入草稿，服务刷新重置草稿、接入刷新保留草稿，自动换端口提示同步', async (t) => {
  const { requests, state } = await mount(t, { previousPort: 17111 })
  assert.match(page(), /17111.*17431/)
  await click('随机端口')
  assert.deepEqual(requests.slice(1), [{ action: 'random' }])
  assert.equal(document.querySelector('input').value, '42001')
  assert.match(page(), /17431\/v1/)
  state.links[0].state = 'linked'
  const accessRefresh = document.querySelector('#wp-access').closest('.wp-row').querySelector('button')
  assert.equal(accessRefresh.textContent, '刷新')
  await act(async () => accessRefresh.click())
  assert.equal(requests.at(-1).action, 'status')
  assert.match(document.querySelector('[data-component="cli"]').textContent, /● 已安装/)
  assert.equal(document.querySelector('input').value, '42001')
  await click('刷新')
  assert.equal(document.querySelector('input').value, '17431')
  await click('随机端口')
  await language('en')
  assert.equal(accessRefresh.textContent, 'Refresh')
  assert.match(page(), /17111.*17431/)
  await click('Apply')
  assert.deepEqual(requests.at(-1), { action: 'start', port: 42001 })
})
test('CLI 默认选中，独立安装和检查', async (t) => {
  const { copied } = await mount(t)
  assert.equal(document.querySelectorAll('[role=tab]').length, 3)
  assert.ok(document.querySelector('#wp-tab-cli[aria-selected=true]'))
  assert.equal(document.querySelectorAll('[data-component] details:not([open])').length, 2)
  scope = '[data-component="cli"]'
  await click('复制给 AI')
  assert.doesNotMatch(copied(), /MCP|Skill/)
  assert.match(copied(), /PATH.*提示我.*不要修改.*shell.*环境变量/)
  await language('en')
  await click('Copy instructions for AI')
  assert.match(copied(), /not on PATH.*let me know.*shell.*environment variables/)
  await language('zh')
  await click('安装')
  await click('确认安装')
  await click('复制给 AI')
  assert.match(copied(), /已安装.*检查/)
  assert.doesNotMatch(copied(), /MCP|Skill/)
  assert.match(copied(), /PATH.*提示我.*不要修改.*shell.*环境变量/)
  await language('en')
  await click('Copy instructions for AI')
  assert.match(copied(), /not on PATH.*let me know.*shell.*environment variables/)
  await language('zh')
})

test('卸载需要确认，可取消，仅卸载选中的组件', async (t) => {
  const { requests, state } = await mount(t)
  for (const id of ['cli', 'whaleport-cli', 'whaleport-mcp']) {
    if (id === 'whaleport-mcp') await switchTab('mcp')
    scope = '[data-component="' + id + '"]'
    await click('安装')
    await click('确认安装')
  }
  await switchTab('cli')
  scope = '[data-component="cli"]'
  await click('卸载')
  await click('取消')
  assert.equal(requests.length, 4)
  scope = '[data-component="whaleport-cli"]'
  await click('卸载')
  await click('确认卸载')
  assert.deepEqual(requests.at(-1), { action: 'uninstall', id: 'whaleport-cli' })
  assert.deepEqual(state.links.map(link => link.state), ['linked', 'missing', 'linked', 'missing'])
  assert.ok(button('安装'))
  await language('en')
  await switchTab('mcp')
  scope = '[data-component="whaleport-mcp"]'
  await click('Uninstall')
  await click('Confirm uninstall')
  assert.ok(button('Install'))
  await switchTab('cli')
  scope = '[data-component="cli"]'
  assert.ok(button('Uninstall'))
})
test('复制 HTTP 配置时重新读取地址和令牌，服务已停止时不写入剪贴板', async (t) => {
  const { state, requests, copied, clipboard } = await mount(t)
  await switchTab('mcp')
  scope = '[role=tabpanel]'
  await click('Streamable HTTP')
  assert.equal(requests.length, 1)
  state.url = 'http://127.0.0.1:43210'
  await click('复制配置')
  const server = JSON.parse(copied()).mcpServers.whaleport
  assert.equal(server.url, state.url + '/mcp')
  assert.equal(server.headers.Authorization, 'Bearer ' + secret)
  state.url = null
  await click('复制配置')
  assert.equal(clipboard.writeText.mock.calls.length, 1)
  assert.ok(!page().includes(secret))
})

test('HTTP 只提供复制配置，预览脱敏，切回 stdio 恢复 AI 入口', async (t) => {
  const { requests } = await mount(t)
  await switchTab('mcp')
  scope = '[role=tabpanel]'
  await click('Streamable HTTP')
  for (const [lang, config, ai, hint] of [
    ['zh', '复制配置', '复制给 AI', /访问令牌.*粘贴到客户端设置.*stdio/],
    ['en', 'Copy configuration', 'Copy instructions for AI', /access token.*client settings.*stdio/],
  ]) {
    await language(lang)
    assert.deepEqual(transportButtons(), [config])
    const preview = document.querySelector(scope + ' pre')
    assert.equal(JSON.parse(preview.textContent).mcpServers.whaleport.headers.Authorization, 'Bearer <TOKEN>')
    assert.match(preview.closest('[role=tabpanel]').textContent, hint)
    assert.ok(!page().includes(secret))
    assert.ok(document.querySelector('[data-component="whaleport-mcp"]').textContent.includes(ai))
    await click('stdio')
    assert.deepEqual(transportButtons(), [ai, config])
    await click('Streamable HTTP')
  }
  assert.deepEqual(requests, [{ action: 'status' }])
})

test('Windows 根据 CLI 目标识别平台，分别转义 PowerShell 的两个绝对路径', async (t) => {
  const nodePath = String.raw`D:\应用 & Fish's 小鲸’s\node.exe`
  const source = String.raw`C:\用户\Fish's & 小鲸’s 港口\bin\whaleport.mjs`
  const { state, copied } = await mount(t, { nodePath, home: String.raw`C:\用户` })
  Object.assign(state.links[0], { source, target: String.raw`C:\用户\.local\bin\whaleport.cmd` })
  await click('刷新')
  assert.equal(document.querySelector('[data-component="cli"] code').textContent, String.raw`%USERPROFILE%\.local\bin\whaleport.cmd`)
  scope = '[data-component="cli"]'
  await click('复制给 AI')
  assert.match(copied(), /用户 PATH.*完整路径.*新开.*终端/)
  assert.ok(copied().includes(state.links[0].target))
  await click('安装')
  assert.match(document.querySelector(scope).textContent, /自动把所在目录加入用户 PATH（新开终端生效）/)
  await click('取消')
  await language('en')
  await click('Install')
  assert.match(document.querySelector(scope).textContent, /adds its folder to your user PATH \(takes effect in new terminals\)/)
  await click('Confirm install')
  await click('Copy instructions for AI')
  assert.match(copied(), /user PATH.*full path.*new terminal/)
  assert.ok(copied().includes(state.links[0].target))
  assert.match(document.querySelector(scope).textContent, /Open a new terminal.*check.*user PATH/)
  await click('Uninstall')
  assert.match(document.querySelector(scope).textContent, /If its folder becomes empty, it will also be removed from your user PATH/)
  await click('Cancel')
  await language('zh')
  assert.match(document.querySelector(scope).textContent, /新开.*终端.*检查.*用户 PATH/)
  await click('卸载')
  assert.match(document.querySelector(scope).textContent, /若所在目录已空，会同时从用户 PATH 移除/)
  await click('取消')
  const launcher = String.raw`& 'D:\应用 & Fish''s 小鲸’’s\node.exe' 'C:\用户\Fish''s & 小鲸’’s 港口\bin\whaleport.mjs'`
  for (const { id, source: skillSource, target } of state.links) {
    await componentTab(id)
    scope = '[data-component="' + id + '"]'
    assert.match(button('复制安装命令').closest('details').textContent, /PowerShell/)
    await click('复制安装命令')
    assert.equal(
      copied(),
      id === 'cli'
        ? launcher + ' install cli'
        : `New-Item -ItemType Directory -Force -Path '${target.replace(/[\\/][^\\/]+$/, '')}' | Out-Null; New-Item -ItemType Junction -Path '${target}' -Target '${skillSource}'`,
    )
    await click('复制给 AI')
    if (id === 'cli') assert.ok(copied().includes(launcher + ' install cli'))
    else assert.match(copied(), /目录联接/)
  }
  await switchTab('mcp')
  scope = '[role=tabpanel]'
  await click('复制配置')
  assert.deepEqual(JSON.parse(copied()).mcpServers.whaleport, { command: nodePath, args: [source, 'mcp', '--profile', 'desktop'] })
  await click('复制给 AI')
  assert.ok(copied().includes(nodePath) && copied().includes(source))
  assert.doesNotMatch(page(), /22\.15/)
  await language('en')
  for (const id of ['whaleport-cli', 'whaleport-mcp', 'whaleport-http']) {
    await componentTab(id)
    scope = '[data-component="' + id + '"]'
    await click('Copy instructions for AI')
    assert.match(copied(), /directory junction/)
    await click('Install')
    await click('Confirm install')
    assert.ok(button('Uninstall'))
  }
})

test('宿主运行时不可用时仅禁用依赖运行时的操作', async (t) => {
  const { state, requests, copied } = await mount(t, { nodePath: null })
  scope = '[data-component="cli"]'
  assert.ok(button('安装').disabled)
  assert.ok(button('复制安装命令').disabled)
  assert.ok(button('复制给 AI').disabled)
  assert.match(page(), /找不到 DSH 内置 Node\.js/)
  scope = '[data-component="whaleport-cli"]'
  assert.ok(!button('复制安装命令').disabled)
  await click('复制安装命令')
  assert.equal(copied(), "mkdir -p '/User Name' && ln -s '/Plugin Dir/whaleport-cli' '/User Name/whaleport-cli'")
  await click('复制给 AI')
  assert.match(copied(), /支持共享目录.*直接.*仅在不支持共享目录时.*问我.*确认后/)
  await click('安装')
  await click('确认安装')
  assert.deepEqual(requests.at(-1), { action: 'install', id: 'whaleport-cli' })
  await switchTab('mcp')
  scope = '[role=tabpanel]'
  assert.ok(button('复制配置').disabled)
  assert.ok(button('复制给 AI').disabled)
  await click('Streamable HTTP')
  await click('复制配置')
  assert.equal(JSON.parse(copied()).mcpServers.whaleport.headers.Authorization, 'Bearer ' + secret)
  assert.deepEqual(transportButtons(), ['复制配置'])
  state.links[0].state = 'linked'
  scope = 'main'
  await click('刷新')
  await language('en')
  await switchTab('cli')
  scope = '[data-component="cli"]'
  assert.match(page(), /DSH’s bundled Node\.js is unavailable/)
  state.links[0].state = 'conflict'
  scope = 'main'
  await click('Refresh')
  scope = '[data-component="cli"]'
  assert.ok(!button('Copy instructions for AI').disabled)
  await click('Copy instructions for AI')
  assert.match(copied(), /conflicts or is inaccessible.*whaleport workspaces --profile desktop/)
  state.links[0].state = 'linked'
  scope = 'main'
  await click('Refresh')
  scope = '[data-component="cli"]'
  await click('Uninstall')
  await click('Confirm uninstall')
  assert.deepEqual(requests.at(-1), { action: 'uninstall', id: 'cli' })
})

test('接入方式切换保留端口草稿和 MCP 传输方式，HTTP API 独立复制和管理 Skill', async t => {
  const { requests, copied, state } = await mount(t)
  await edit('18881')
  await switchTab('mcp')
  assert.equal(button('stdio').getAttribute('aria-pressed'), 'true')
  await click('Streamable HTTP')
  await switchTab('http')
  scope = '[role=tabpanel]'
  const panel = document.querySelector(scope)
  assert.match(panel.textContent, /17431\/v1.*Bearer.*调用示例.*curl -X POST.*接口列表.*dispatch.*HTTP API Skill/s)
  assert.deepEqual([...panel.querySelectorAll('.wp-api-doc code')].map((c) => c.textContent), [
    'workspaces', 'models', 'permissions', 'sessions', 'dispatch', 'resume', 'configure', 'stop',
    'respond', 'status', 'progress', 'wait', 'result', 'preferences', 'setPreferences',
  ])
  assert.match(panel.querySelector('.wp-api-doc').textContent, /\[autoHandoff\].*\[autoHandoff\].*单次最长 30 分钟/s)
  assert.match(panel.textContent, /configure 至少传一项/)
  assert.ok(!panel.textContent.includes(secret))
  assert.equal(document.querySelector('input[type=number]').value, '18881')
  await click('复制地址')
  assert.equal(copied(), state.url + '/v1')
  assert.deepEqual(requests, [{action:'status'}])
  await click('复制令牌')
  assert.equal(copied(), secret)
  assert.match(panel.textContent, /已复制令牌/)
  await click('复制示例')
  assert.match(copied(), /curl -X POST http:\/\/127\.0\.0\.1:17431\/v1\/workspaces/)
  assert.ok(!copied().includes(secret))
  const feedbackEl = panel.querySelector('[role=status]')
  const exampleDetails = button('复制示例').closest('details')
  assert.ok(exampleDetails.compareDocumentPosition(feedbackEl) & 4)
  await click('安装')
  await click('确认安装')
  assert.deepEqual(requests.at(-1), {action:'install', id:'whaleport-http'})
  assert.equal(button('复制安装命令'), undefined)
  assert.ok(button('复制给 AI'))
  await switchTab('mcp')
  assert.equal(button('Streamable HTTP').getAttribute('aria-pressed'), 'true')
  await switchTab('http')
  await language('en')
  assertEnglishPage()
  const englishApiDoc = document.querySelector('[role=tabpanel] .wp-api-doc').textContent
  assert.match(englishApiDoc, /\[autoHandoff\].*\[autoHandoff\].*up to 30 minutes per request/s)
  assert.match(document.querySelector('[role=tabpanel]').textContent, /configure requires at least one/)
  await click('Uninstall')
  await click('Confirm uninstall')
  assert.equal(state.links[3].state, 'missing')
  scope = 'main'
  await click('Stop service')
  assert.doesNotMatch(document.querySelector('[role=tabpanel]').textContent, /127\.0\.0\.1/)
  scope = '[data-component="whaleport-http"]'
  assert.ok(button('Install'))
})

test('接入方式支持方向键及首尾跳转，不更改服务或提交未确认的安装或卸载', async t => {
  const { requests } = await mount(t)
  scope = '[data-component="cli"]'
  await click('安装')
  const select = async (key, id) => {
    const active = document.querySelector('[role=tab][aria-selected=true]')
    await act(async () => active.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })))
    assert.equal(document.activeElement.id, 'wp-tab-' + id)
    assert.equal(document.querySelector('[role=tabpanel]').getAttribute('aria-labelledby'), 'wp-tab-' + id)
  }
  await select('ArrowLeft', 'http')
  await select('ArrowRight', 'cli')
  await select('End', 'http')
  await select('Home', 'cli')
  scope = '[data-component="cli"]'
  assert.ok(button('安装'))
  assert.deepEqual(requests, [{ action: 'status' }])
})

test('两种 MCP 预览默认收起，复制和 Skill 安装入口独立可用', async t => {
  const { copied } = await mount(t)
  await switchTab('mcp')
  scope = '[role=tabpanel]'
  for (const [mode, label, copyLabel, install] of [
    ['stdio', '查看配置 JSON', '复制配置', '安装'],
    ['Streamable HTTP', 'View configuration JSON', 'Copy configuration', 'Install'],
  ]) {
    if (mode !== 'stdio') await language('en')
    await click(mode)
    const preview = document.querySelector(scope + ' pre').closest('details')
    assert.equal(preview.open, false)
    assert.equal(button(copyLabel).closest('details'), null)
    assert.equal(button(install).closest('details'), null)
    await click(copyLabel)
    const server = JSON.parse(copied()).mcpServers.whaleport
    if (mode === 'stdio') assert.equal(server.command, nodePath)
    else assert.equal(server.headers.Authorization, 'Bearer ' + secret)
    const summary = preview.querySelector('summary')
    assert.equal(summary.textContent, label)
    await act(async () => summary.click())
    assert.ok(preview.open)
    assert.ok(!preview.textContent.includes(secret))
  }
  const other = button('Copy install command').closest('details')
  assert.match(other.textContent, /Other installation methods.*terminal.*assistant/i)
})

test('安装前说明命令行与共享范围，用户路径只在界面缩写，安装与卸载确认留在标题行', async t => {
  const home = '/Users/Test User'
  const { state, copied } = await mount(t, { home, connection: home + '/.dsh/whaleport/connection.json' })
  state.links[0].target = home + '/.local/bin/whaleport'
  state.links[0].source = home + '2/Plugin/whaleport.mjs'
  for (const link of state.links.slice(1)) link.target = home + '/.agents/skills/' + link.id
  await click('刷新')
  assert.match(page(), /~\/.dsh\/whaleport\/connection.json/)
  for (const { id, source, target } of state.links) {
    await componentTab(id)
    scope = '[data-component="' + id + '"]'
    const component = document.querySelector(scope)
    const path = [...component.querySelectorAll('code')].find((c) => c.title === target)
    assert.equal(path.textContent, target.replace(home, '~'))
    assert.equal(path.title, target)
    assert.match(component.textContent, id === 'cli' ? /大部分终端环境的通用路径.*仅检测该位置的安装状态/ : /大部分 AI 客户端的通用 Skill 目录.*仅检测该位置的安装状态/)
    await click('复制安装命令')
    assert.ok(copied().includes(source))
    if (id !== 'cli') assert.ok(copied().includes(target))
    await click('复制给 AI')
    assert.ok(copied().includes(target))
    const header = button('安装').closest('.wp-row')
    await click('安装')
    assert.ok(header.contains(button('取消')) && header.contains(button('确认安装')))
    assert.ok(component.querySelector('details'))
    await click('确认安装')
    assert.match(header.textContent, /✓ 安装成功/)
    await click('卸载')
    assert.ok(component.textContent.includes(id === 'cli'
      ? '将移除共享的 whaleport 命令，其他 DSH 实例也将无法通过该命令调用。'
      : '将移除共享的 Skill 链接，使用该目录的其他助手也会受到影响。插件本身不受影响。'))
    await language('en')
    assert.ok(component.textContent.includes(id === 'cli'
      ? 'This will remove the shared whaleport command. Other DSH instances will also lose access to it.'
      : 'This will remove the shared Skill link. Other assistants using this directory will also be affected. The plugin itself is unaffected.'))
    await language('zh')
    assert.ok(header.contains(button('取消')) && header.contains(button('确认卸载')))
    assert.ok(component.querySelector('details'))
    await click('取消')
    assert.match(header.textContent, /● 已安装/)
  }
  await language('en')
  assert.match(page(), /Shared Skills directory used by most AI clients.*only checks this location/i)
  assert.match(page(), /Refresh.*reopen Settings.*only the install path above is checked/i)
})

test('安装、卸载和复制成功短提示自动消失，保持最新状态且重置计时', async t => {
  const { requests } = await mount(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  scope = '[data-component="cli"]'
  const status = () => document.querySelector(scope + ' [role=status]')
  await click('安装')
  await click('确认安装')
  assert.match(status().textContent, /安装成功/)
  await act(async () => t.mock.timers.tick(1500))
  const header = button('卸载').closest('.wp-row')
  await click('卸载')
  assert.ok(header.contains(button('取消')) && header.contains(button('确认卸载')))
  await click('确认卸载')
  await act(async () => t.mock.timers.tick(1100))
  assert.match(status().textContent, /卸载成功/)
  await act(async () => t.mock.timers.tick(1400))
  assert.equal(status(), null)
  assert.doesNotMatch(header.textContent, /已安装/)
  await click('复制安装命令')
  assert.match(status().textContent, /已复制安装命令/)
  await act(async () => t.mock.timers.tick(2500))
  assert.equal(status(), null)
  assert.equal(requests.length, 3)
})

test('连接配置损坏未重建时，两处复制令牌按钮和标题前缀控件均禁用', async (t) => {
  await mount(t, {
    url: null,
    enabled: false,
    error: 'Cannot read the connection settings. Start the service to rebuild them, then update client tokens.',
  })
  scope = 'main'
  for (const label of ['标题前缀', 'WPort', '客户端', '接入方式']) assert.ok(button(label).disabled)
  assert.ok(button('复制令牌').disabled)
  await switchTab('http')
  scope = '[role=tabpanel]'
  assert.ok(button('复制令牌').disabled)
})

test('横幅加载失败后移除图片', async t => {
  await mount(t)
  const root = document.querySelector('.wp-settings')
  assert.equal(root.querySelector('.wp-settings-heading'), null)
  assert.equal(root.querySelector('h2'), null)
  const banner = root.querySelector('img.wp-banner[src="/api/whaleport/banner"]')
  assert.ok(banner)
  assert.equal(banner.parentElement, root)
  assert.equal(banner.getAttribute('alt'), '')
  assert.notEqual(banner.getAttribute('loading'), 'lazy')
  await act(async () => banner.dispatchEvent(new window.Event('error')))
  assert.equal(root.querySelector('img'), null)
})

test('取消最后一项关闭前缀，再开启恢复原选择', async t => {
  const { requests } = await mount(t)
  await click('接入方式')
  await click('WPort')
  await click('接入方式')
  assert.deepEqual(requests.at(-1), { action: 'titlePrefix', titlePrefixEnabled: false, titlePrefixParts: ['tool'] })
  assert.equal(button('标题前缀').getAttribute('aria-checked'), 'false')
  await click('标题前缀')
  assert.equal(button('接入方式').getAttribute('aria-pressed'), 'true')
  assert.equal(button('WPort').getAttribute('aria-pressed'), 'false')
})

test('前缀多选、开关与局部错误反馈', async t => {
  const { requests, state } = await mount(t)
  assert.equal(document.querySelector('.wp-settings-heading'), null)
  assert.equal(document.querySelector('.wp-settings h2'), null)
  assert.equal(button('WPort').getAttribute('aria-pressed'), 'true')
  const toggle = button('标题前缀')
  assert.equal(toggle.closest('section').querySelector('strong').textContent, '会话标题')
  assert.equal(toggle.getAttribute('role'), 'switch')
  assert.equal(toggle.getAttribute('aria-checked'), 'true')
  await click('接入方式')
  await click('客户端')
  assert.deepEqual(requests.at(-1).titlePrefixParts, ['whaleport', 'client', 'tool'])
  assert.ok(page().includes('前缀顺序固定为「WPort → 客户端 → 接入方式」。当前示例：[WPort][Codex][CLI] 任务。勾选「客户端」时，新建会话或修改标题须提供客户端短名。'))
  await click('接入方式')
  await click('WPort')
  await click('标题前缀')
  assert.equal(button('标题前缀').getAttribute('aria-checked'), 'false')
  assert.deepEqual(requests.at(-1), { action: 'titlePrefix', titlePrefixEnabled: false, titlePrefixParts: ['client'] })
  assert.equal(button('客户端'), undefined)
  await click('标题前缀')
  state.rejectPrefix = true
  await click('接入方式')
  assert.match(button('接入方式').closest('section').querySelector('[role=alert]').textContent, /前缀/)
  assert.equal(button('客户端').getAttribute('aria-pressed'), 'true')
  state.rejectPrefix = false
  await click('WPort')
  await click('客户端')
  await language('en')
  const card = button('Title prefix').closest('section')
  assert.equal(card.querySelector('strong').textContent, 'Session titles')
  assert.equal(card.querySelector('.wp-note').textContent, prefixHelp)
})

for (const [profile, label] of [['desktop', 'Desktop'], ['web', 'Web']]) {
  test(label + ' 服务标识与 stdio 配置', async t => {
    const { copied } = await mount(t, { profile })
    assert.ok(page().includes(label))
    assert.match(page(), /当前实例的 DSH 界面处理/)
    scope = '[data-component="cli"]'
    await click('复制给 AI')
    assert.ok(copied().includes('whaleport workspaces --profile ' + profile))
    scope = ''
    await switchTab('mcp')
    scope = '[role=tabpanel]'
    await click('复制配置')
    const args = JSON.parse(copied()).mcpServers.whaleport.args
    assert.deepEqual(args, [exe, 'mcp', '--profile', profile])
    await click('复制给 AI')
    assert.ok(copied().includes(`「--profile」、「${profile}」`))
    await language('en')
    assert.match(page(), /handled in the DSH interface for this instance\./)
  })
}

test('设置页错误文案中译覆盖 backend 设置接口抛出的全部已知英文错误', () => {
  const client = readFileSync('src/client.js', 'utf8')
  const index = readFileSync('src/index.js', 'utf8')
  const local = readFileSync('src/local.js', 'utf8')
  const start = client.indexOf('const errors = new Map(')
  const end = client.indexOf('const css = `')
  assert.ok(start > 0 && end > start, 'failed to locate errors map in src/client.js')
  const translate = vm.runInNewContext(client.slice(start, end) + '\nchineseError')
  const expected = [
    'Only the local settings page can access these settings.',
    'The service has been unloaded.',
    'Cannot read the connection settings. Start the service to rebuild them, then update client tokens.',
    'Enter a whole number from 1 to 65535.',
    'Invalid title prefix settings.',
    'Unknown settings action.',
    'Unknown component.',
    'Cannot find the DSH Node.js runtime.',
    'Expected application/json.',
    'The request exceeds 1 MiB.',
    'Invalid JSON.',
    'Invalid preferences settings.',
    'Cannot read preferences file.',
    'Preferences file is not valid UTF-8.',
    'Preferences exceed the 16 KiB limit.',
    'Preferences are busy. Try again shortly.',
    'Preferences changed. Reload preferences and try again.',
    'Invalid argument: content',
    'Invalid argument: expectedVersion',
    'The target already exists or cannot be checked. Inspect /tmp/example',
    'Failed to update user PATH: access denied',
  ]
  for (const msg of expected) {
    const out = translate(msg)
    assert.notEqual(out, msg, `missing zh translation for: ${msg}`)
    assert.match(out, /\p{Script=Han}/u, `translation lacks Chinese text for: ${msg}`)
  }
  // 静态核对：src/index.js 中抛出的固定英文错误句与 src/local.js 设置相关错误均在 expected 中登记。
  const indexMessages = new Set()
  for (const [, msg] of index.matchAll(/(?:throw Error|error = )\('([^']+)'\)/g)) {
    if (msg !== 'Unknown operation.') indexMessages.add(msg)
  }
  for (const [, msg] of index.matchAll(/return json\(res, 403, \{ error: '([^']+)' \}\)/g)) {
    if (msg.includes('settings page')) indexMessages.add(msg)
  }
  for (const msg of indexMessages) {
    assert.ok(expected.includes(msg), `untracked settings error in src/index.js: ${msg}`)
  }
  for (const msg of [
    'Invalid title prefix settings.',
    'Unknown component.',
    'Cannot find the DSH Node.js runtime.',
    'The target already exists or cannot be checked. Inspect ',
    'Failed to update user PATH: ',
  ]) {
    assert.ok(local.includes(msg), `missing expected local.js message fragment: ${msg}`)
  }
})

test('调用偏好卡片支持字节计数、4 KiB 提醒、16 KiB 阻止、开关作用范围、冲突保留草稿与其他操作不覆盖草稿', async t => {
  scope = '[data-section="preferences"]'
  let conflictNext = false
  const { requests } = await mount(t, {
    preferencesWritable: false,
    preferencesPath: '/User Name/.dsh/whaleport/preferences.md',
    preferences: { content: '初始偏好', version: '0123456789abcdef', error: null },
    onAction(action, body, state) {
      if (action === 'preferencesWritable') {
        state.preferencesWritable = body.preferencesWritable
        return true
      }
      if (action === 'savePreferences') {
        if (conflictNext) {
          conflictNext = false
          state.preferences = { content: '外部最新版', version: 'fedcba9876543210', error: null }
          throw Error('Preferences changed. Reload preferences and try again.')
        }
        state.preferences = {
          content: body.content,
          version: body.content.trim() ? 'aaaaaaaaaaaaaaaa' : null,
          error: null,
        }
        return true
      }
      return false
    },
  })
  const textarea = () => document.querySelector('[data-section="preferences"] textarea')
  const setText = (value) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(textarea(), value)
      textarea().dispatchEvent(new window.Event('input', { bubbles: true }))
    })
  assert.equal(textarea().value, '初始偏好')
  assert.match(document.querySelector(scope).textContent, /仅禁止通过当前实例的 CLI、MCP 和 HTTP API 修改/)

  // 编辑草稿后，切换开关与刷新状态不得覆盖草稿与基准版本
  await setText('我的未保存草稿')
  assert.match(document.querySelector(scope).textContent, /7 字 · 未保存/)
  await click('允许通过当前实例修改')
  assert.equal(textarea().value, '我的未保存草稿')
  scope = 'main'
  await click('刷新')
  scope = '[data-section="preferences"]'
  assert.equal(textarea().value, '我的未保存草稿')

  // > 4 KiB 温和提醒（显示占比），> 16 KiB 阻止保存
  await setText('x'.repeat(4097))
  assert.match(document.querySelector(scope).textContent, /内容偏长（已用 26%）/)
  assert.equal(button('保存').disabled, false)
  await setText('x'.repeat(16385))
  assert.match(document.querySelector(scope).textContent, /已超出上限（约 5,400 汉字）/)
  assert.equal(button('保存').disabled, true)

  // 保存冲突时保留草稿，主动点击重载才覆盖
  await setText('冲突草稿')
  conflictNext = true
  await click('保存')
  assert.equal(requests.findLast(r => r.action === 'savePreferences').expectedVersion, '0123456789abcdef')
  assert.equal(textarea().value, '冲突草稿')
  assert.match(document.querySelector(scope).textContent, /草稿已保留/)

  // 重载失败（后端返回 preferences.error）时保留草稿并显示错误，不提示重载成功
  let failReload = true
  await act(async () => {
    const orig = globalThis.fetch
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body)
      if (failReload && body.action === 'status') {
        failReload = false
        const res = await orig(url, init)
        const json = await res.json()
        return Response.json({
          ...json,
          preferences: { content: '', version: null, error: 'Cannot read preferences file.' },
        })
      }
      return orig(url, init)
    }
    try {
      button('重新加载最新偏好').click()
      await new Promise(r => setTimeout(r, 0))
    } finally {
      globalThis.fetch = orig
    }
  })
  assert.equal(textarea().value, '冲突草稿')
  assert.match(document.querySelector(scope).textContent, /无法读取调用偏好文件/)
  assert.doesNotMatch(document.querySelector(scope).textContent, /已重新加载最新调用偏好/)

  await click('重新加载最新偏好')
  assert.equal(textarea().value, '外部最新版')
})

test('首次加载偏好读取失败后，用户输入草稿再点普通刷新不覆盖草稿', async t => {
  scope = '[data-section="preferences"]'
  const { state } = await mount(t, {
    preferencesWritable: false,
    preferencesPath: '/User Name/.dsh/whaleport/preferences.md',
    preferences: { content: '', version: null, error: 'Cannot read preferences file.' },
  })
  const textarea = () => document.querySelector('[data-section="preferences"] textarea')
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(textarea(), 'draft')
    textarea().dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  // 文件恢复可读后点普通刷新：必须尊重 dirty 状态保留草稿
  state.preferences = { content: 'on disk', version: '0123456789abcdef', error: null }
  scope = 'main'
  await click('刷新')
  scope = '[data-section="preferences"]'
  assert.equal(textarea().value, 'draft')
})
