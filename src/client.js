window.__ModuleLoader__.load({
  id: '@yulaiz/dsh-whaleport',
  factory(require) {
    const PACKAGE_NAME = '@yulaiz/dsh-whaleport'
    const { createElement: h, useState, useEffect, useRef } = require('react')
    const names = { cli: 'CLI', 'whaleport-cli': 'CLI Skill', 'whaleport-mcp': 'MCP Skill', 'whaleport-http': 'HTTP API Skill' }
    const isChinese = (lang) => /^zh(?:-|$)/i.test(lang)
    const documentChinese = () => typeof document !== 'undefined' && isChinese(document.documentElement.lang)
    const errors = new Map([
      ['无法读取服务设置。', 'Could not read service settings.'],
      ['仅允许本机设置页访问。', 'Only the local settings page can access these settings.'],
      ['服务已卸载。', 'The service has been unloaded.'],
      ['无法读取连接配置，请启动服务以重建配置并更新客户端令牌。',
        'Cannot read the connection settings. Start the service to rebuild them, then update client tokens.'],
      ['端口应为 1 到 65535 之间的整数。', 'Enter a whole number from 1 to 65535.'],
      ['标题前缀设置无效。', 'Invalid title prefix settings.'],
      ['未知设置操作。', 'Unknown settings action.'],
      ['未知组件。', 'Unknown component.'],
      ['找不到 DSH 的 Node.js 运行时。', 'Cannot find the DSH Node.js runtime.'],
      ['需要 application/json。', 'Expected application/json.'],
      ['请求超过 1 MiB。', 'The request exceeds 1 MiB.'],
      ['无效的 JSON。', 'Invalid JSON.'],
      ['调用偏好设置无效。', 'Invalid preferences settings.'],
      ['无法读取调用偏好文件。', 'Cannot read preferences file.'],
      ['调用偏好文件不是有效的 UTF-8 编码。', 'Preferences file is not valid UTF-8.'],
      ['调用偏好超过 16 KiB 上限。', 'Preferences exceed the 16 KiB limit.'],
      ['调用偏好正在被其他实例写入，请稍后重试。', 'Preferences are busy. Try again shortly.'],
      ['调用偏好已被其他入口修改。你的草稿已保留，可先查看或重新加载最新版本后再保存。', 'Preferences changed. Reload preferences and try again.'],
      ['参数无效：content。', 'Invalid argument: content'],
      ['参数无效：expectedVersion。', 'Invalid argument: expectedVersion'],
    ].map(([zh, en]) => [en, zh]))
    function chineseError(message) {
      const prefix = 'The target already exists or cannot be checked. Inspect '
      if (message.startsWith(prefix))
        return '目标已存在或无法检查，请手动确认 ' + message.slice(prefix.length) + '。'
      const pathPrefix = 'Failed to update user PATH: '
      if (message.startsWith(pathPrefix))
        return '已更新命令文件，但更新用户 PATH 失败：' + message.slice(pathPrefix.length)
      return errors.get(message) ?? message
    }
    const css = `
      .wp-settings {font-size:13px;line-height:1.6;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
      .wp-banner {width:100%;aspect-ratio:3/1;max-height:200px;object-fit:cover;display:block;margin:0 0 16px;
        border-radius:var(--dsw-radius-xl,14px);border:1px solid var(--dsw-alias-settings-card-stroke,#8884);box-sizing:border-box}
      .wp-settings .wp-parts {display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
      .wp-settings .wp-parts button {border-radius:999px;corner-shape:round;padding:4px 12px}
      .wp-settings .wp-parts [aria-pressed=true] {background:var(--dsw-alias-interactive-bg-hover,#8882);
        border-color:var(--dsw-alias-button-primary-fill,#3467cf);font-weight:600}
      .wp-parts button::before {content:'✓';visibility:hidden;margin-right:5px}
      .wp-parts [aria-pressed=true]::before {visibility:visible}
      .wp-settings section {padding:16px;margin-bottom:16px;border-radius:var(--dsw-radius-xl,14px);
        border:1px solid var(--dsw-alias-settings-card-stroke,#8884);background:var(--dsw-alias-settings-card-fill)}
      .wp-settings .wp-row {display:flex;align-items:center;flex-wrap:wrap;gap:8px}
      .wp-settings .wp-row>strong {margin-right:auto;font-weight:600}
      .wp-settings .wp-block {border-top:1px solid var(--dsw-alias-border-l2,#8883);margin-top:12px;padding-top:12px}
      .wp-settings button,.wp-settings input[type=number] {font:inherit;color:inherit;background:transparent;
        padding:4px 10px;border-radius:var(--dsw-radius-sm,6px);border:1px solid var(--dsw-alias-border-l3,#8885)}
      .wp-settings button:enabled {cursor:pointer}
      .wp-settings button:enabled:hover:not(.wp-primary,[aria-pressed=true],[aria-selected=true]) {background:var(--dsw-alias-interactive-bg-hover,#8882)}
      .wp-settings button.wp-switch {display:inline-flex;align-items:center;gap:8px;border:0;position:relative}
      .wp-switch::after {content:'';flex-shrink: 0;width:34px;height:20px;border-radius:999px;corner-shape:round;background:#808080}
      .wp-switch::before {content:'';position:absolute;right:27px;width:14px;height:14px;border-radius:50%;corner-shape:round;background:white}
      .wp-switch[aria-checked=true]::after {background:var(--dsw-alias-button-primary-fill,#3467cf)}
      .wp-switch[aria-checked=true]::before {right:13px}
      .wp-settings button:disabled {opacity:.48}
      .wp-settings button.wp-primary:enabled {
        color:var(--dsw-alias-label-primary-inverted,white);background:var(--dsw-alias-button-primary-fill,#3467cf)}
      .wp-settings .wp-row+.wp-row,.wp-settings button+.wp-row {margin-top:8px}
      .wp-settings input[type=number] {width:7em}
      .wp-settings label {display:inline-flex;align-items:center;gap:6px}
      .wp-settings code,.wp-settings pre {font:12px/1.6 ui-monospace,monospace;white-space:pre-wrap;user-select:text}
      .wp-settings pre {padding:10px 12px;margin:10px 0;background:#8881;border-radius:var(--dsw-radius-md,9px)}
      .wp-settings .wp-note {color:var(--dsw-alias-label-secondary);font-size:12px;margin:5px 0}
      .wp-settings .wp-ok {color:light-dark(#08775b,#65cfb4)}
      .wp-settings .wp-success {background:light-dark(#e3f6ec,#133e33);border-radius:999px;corner-shape:round;
        padding:2px 9px;font-size:12px;font-weight:600}
      .wp-settings .wp-actions {display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end;margin-left:auto}
      .wp-settings .wp-error {color:light-dark(#b03b25,#ff9888)}
      .wp-settings .wp-warn {color:light-dark(#9a6700,#e3b341);font-size:12px;margin:5px 0}
      .wp-settings .wp-pref-text {width:100%;min-height:110px;resize:vertical;box-sizing:border-box;
        font:12px/1.6 ui-monospace,monospace;padding:8px 10px;margin-top:8px;color:inherit;
        background:transparent;border-radius:var(--dsw-radius-md,9px);border:1px solid var(--dsw-alias-border-l3,#8885)}
      .wp-settings summary {cursor:pointer;font-weight:600;padding:6px 0}
      .wp-settings details {margin-top:8px}
      .wp-settings .wp-segments {display:flex;gap:2px;padding:2px;border-radius:var(--dsw-radius-md,9px);max-width:100%;
        background:var(--dsw-alias-interactive-bg-hover,#8882)}
      .wp-settings .wp-segments[role=tablist] {margin:10px 0 12px}
      .wp-settings .wp-segments button {border-color:transparent;min-width:0;line-height:18px;
        color:var(--dsw-alias-label-secondary);padding:4px 10px}
      .wp-settings .wp-segments [role=tab] {flex:1 1 0;padding:5px 2px}
      .wp-settings .wp-segments button:is([aria-selected=true],[aria-pressed=true]):enabled {
        background:var(--dsw-alias-settings-card-fill,Canvas);color:var(--dsw-alias-label-primary,CanvasText);
        border-color:var(--dsw-alias-border-l2,#8883);font-weight:600;box-shadow:0 1px 2px #0001}
      .wp-settings .wp-install-option {display:flex;align-items:center;justify-content:space-between;
        flex-wrap:wrap;gap:4px 12px;margin:8px 0}
      .wp-settings .wp-install-option .wp-note {flex:1 1 185px;margin:0}
      .wp-settings .wp-api-row {display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0}
      .wp-settings .wp-api-row button {margin-left:auto}
      .wp-settings .wp-api-doc {display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:6px 0}
      .wp-settings .wp-feedback {margin-top:8px;background:var(--dsw-alias-settings-card-fill,Canvas);
        border:1px solid var(--dsw-alias-border-l3,#8885);padding:8px 12px;border-radius:var(--dsw-radius-md,9px)}
    `
    const row = (...children) => h('div', { className: 'wp-row' }, ...children)
    const note = (...children) => h('div', { className: 'wp-note' }, ...children)
    const code = (text) => h('code', null, text)
    const warning = (text) => h('div', { className: 'wp-error', role: 'alert' }, text)

    async function request(action, fields) {
      const response = await fetch('/api/whaleport/settings', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...fields }),
      })
      const data = await response.json().catch(() => {
        throw Error('Could not read service settings.')
      })
      if (!response.ok) throw Object.assign(Error(data.error || 'Could not read service settings.'), { code: data.code })
      return data
    }

    const httpServer = (url, token) => ({
      type: 'http', url: url + '/mcp', headers: { Authorization: 'Bearer ' + token },
    })
    const configuration = (server) => JSON.stringify({ mcpServers: { whaleport: server } }, null, 2)

    function installPrompt({ id, source, target, state }, command, windows, tr, profile) {
      if (id !== 'cli') {
        const shared = state === 'conflict'
          ? tr(`共享路径「${target}」冲突或无法访问，若客户端支持共享目录，请先排查原因。`,
              `The shared path "${target}" conflicts or is inaccessible. If this client supports the shared directory, diagnose the issue first.`)
          : tr(`若客户端支持共享目录，请直接复用或创建「${target}」。`,
              `If this client supports the shared directory, use the existing link at "${target}" or create it there.`)
        return tr(
          `请为当前客户端安装 ${id}，使用指向「${source}」的${windows ? '目录联接' : '软链接'}。${shared}仅在不支持共享目录时，列出可用的安装范围和路径，问我选哪一个，确认后再安装。最后检查客户端能否识别该 Skill。`,
          `Install ${id} for this client using a ${windows ? 'directory junction' : 'symlink'} pointing to "${source}". ${shared} Only if the shared directory is unsupported, list the available scopes and paths, ask me to choose and wait for confirmation before installing. Check that the client recognizes the Skill.`,
        )
      }
      if (state === 'conflict')
        return tr(`请排查 whaleport 安装路径「${target}」冲突或无法访问的原因。确认命令来源无误后，用 whaleport workspaces --profile ${profile} 验证连接。`,
          `Diagnose why the whaleport installation path "${target}" conflicts or is inaccessible. After verifying the command is genuine, check the connection with whaleport workspaces --profile ${profile}.`)
      const start = state === 'linked'
        ? tr(`本机已安装 whaleport，请先检查命令能否运行并连接 DSH。如需重新安装，请在${windows ? ' PowerShell' : '终端'}运行下面的命令。`,
            `The whaleport CLI is installed. Check that it runs and connects to DSH. To reinstall it, run the command below in ${windows ? 'PowerShell' : 'your terminal'}.`)
        : tr(`请在${windows ? ' PowerShell' : '终端'}运行下面的命令，将 whaleport 安装到「${target}」，然后检查命令能否运行并连接 DSH。`,
            `Run the command below in ${windows ? 'PowerShell' : 'your terminal'} to install whaleport at "${target}", then check that it runs and connects to DSH.`)
      const check = tr(
        `验证连接时请运行 whaleport workspaces --profile ${profile}。`,
        `Verify the connection with whaleport workspaces --profile ${profile}.`,
      )
      const pathHint = windows
        ? tr(`安装命令会自动配置用户 PATH。若当前终端找不到 whaleport，请用完整路径「${target}」验证连接，并提醒我新开终端。无需另行修改 PATH。`,
            `The installer updates the user PATH. If this terminal can’t find whaleport, verify the connection using the full path "${target}" and ask me to open a new terminal. No further PATH changes are needed.`)
        : tr('若安装目录不在 PATH 中，提示我即可，不要修改我的 shell 配置或系统环境变量。',
            'If the install directory is not on PATH, let me know instead of modifying my shell configuration or system environment variables.')
      return [start, command, check, pathHint].filter(Boolean).join('\n\n')
    }

    function mcpAccess(url, http, stdio, tr) {
      if (http) return url ? { config: configuration(httpServer(url, '<TOKEN>')) } : {}
      if (!stdio) return {}
      const prompt = tr(
        `请在当前客户端添加名为「whaleport」的 MCP 服务，使用 stdio 方式启动。\n命令：${stdio.command}\n参数：${stdio.args.map(arg => '「' + arg + '」').join('、')}\n配置完成后，如需要重启或重载客户端才能生效请提示我；若当前会话已加载，则验证 MCP 工具是否可用。`,
        `Add an MCP server named "whaleport" in this client using stdio.\nCommand: ${stdio.command}\nArguments: ${stdio.args.map(arg => '"' + arg + '"').join(', ')}\nAfter configuring, tell me if a restart or reload is required for it to take effect; if it is already loaded in this session, verify that the MCP tools are available.`,
      )
      return { config: configuration(stdio), prompt }
    }

    const listeners = new Set()
    function Settings() {
      const [zh, setZh] = useState(documentChinese)
      useEffect(() => {
        listeners.add(setZh)
        setZh(documentChinese())
        return () => listeners.delete(setZh)
      }, [])
      const tr = (cn, en) => (zh ? cn : en)
      const states = {
        linked: tr('● 已安装', '● Installed'),
        conflict: tr('路径冲突', 'Path conflict'),
      }
      const [data, setData] = useState(null)
      const [draft, setDraft] = useState(null)
      const [bannerFailed, setBannerFailed] = useState(false)
      const [busy, setBusy] = useState(false)
      const [feedback, setFeedback] = useState(null)
      const [confirm, setConfirm] = useState(false)
      const [tab, setTab] = useState('cli')
      const [mode, setMode] = useState('stdio')
      const [prefDraft, setPrefDraft] = useState('')
      const [prefBaseVersion, setPrefBaseVersion] = useState(null)
      const [prefDirty, setPrefDirty] = useState(false)
      const [prefConflict, setPrefConflict] = useState(false)
      const [prefLoaded, setPrefLoaded] = useState(false)
      const prefDirtyRef = useRef(false)
      const prefLoadedRef = useRef(false)
      const updatePrefDirty = (dirty) => {
        prefDirtyRef.current = dirty
        setPrefDirty(dirty)
      }
      const syncPreferences = (pref) => {
        if (!pref) return
        setPrefDraft(pref.content ?? '')
        setPrefBaseVersion(pref.version ?? null)
        updatePrefDirty(false)
        setPrefConflict(false)
        prefLoadedRef.current = true
        setPrefLoaded(true)
      }

      useEffect(() => {
        if (!feedback?.success && !feedback?.autoHide) return
        const timer = setTimeout(() => setFeedback(null), 2500)
        return () => clearTimeout(timer)
      }, [feedback])

      async function copy(text, label, englishLabel, area) {
        try {
          await window.navigator.clipboard.writeText(text)
          setFeedback({ area, autoHide: true, copied: true, text: '已复制' + label, en: englishLabel + ' copied' })
        } catch {
          setFeedback({
            area, error: true,
            text: '复制失败，请检查剪贴板权限。',
            en: 'Copy failed. Check clipboard permissions.',
          })
        }
      }
      async function run(action, fields, feedbackArea) {
        const area = action === 'install' || action === 'uninstall'
          ? fields.id
          : action === 'copyHttp' ? 'mcp' : feedbackArea
        setBusy(true)
        setFeedback(null)
        setConfirm(false)
        try {
          const { token, ...status } = await request(
            action === 'copyHttp' ? 'token' : action === 'reloadPreferences' ? 'status' : action,
            fields,
          )
          if (action === 'random') {
            setDraft(String(status.port))
            return
          }
          setData(status)
          if (status.preferences && !status.preferences.error && (action === 'savePreferences' || !prefDirtyRef.current)) {
            syncPreferences(status.preferences)
          }
          if (action === 'savePreferences') {
            if (status.preferences?.error) {
              setFeedback({ area: 'preferences', error: true, text: chineseError(status.preferences.error), en: status.preferences.error })
            } else {
              setFeedback({
                area: 'preferences', success: true,
                text: status.preferences?.version ? '调用偏好已保存。' : '调用偏好已清空。',
                en: status.preferences?.version ? 'Preferences saved.' : 'Preferences cleared.',
              })
            }
          }
          if (action === 'reloadPreferences') {
            if (status.preferences?.error) {
              setFeedback({ area: 'preferences', error: true, text: chineseError(status.preferences.error), en: status.preferences.error })
            } else if (status.preferences) {
              syncPreferences(status.preferences)
              setFeedback({
                area: 'preferences', autoHide: true,
                text: '已重新加载最新调用偏好。',
                en: 'Reloaded latest preferences.',
              })
            }
          }
          if (action === 'start') {
            setDraft(null)
            if (status.url && data.port !== status.port)
              setFeedback({
                text: `已改用端口 ${status.port}。如果你手动填写过连接地址，请同步更新。`,
                en: `Now using port ${status.port}. Update any addresses you entered manually.`,
              })
          }
          if (action === 'copyHttp') {
            if (!status.url || !token) {
              setFeedback({ area, error: true, text: '未能获取连接地址或令牌，请检查服务状态。',
                en: 'Could not get the URL or token. Check the service status.' })
              return
            }
            await copy(configuration(httpServer(status.url, token)), '配置', 'Configuration', area)
          }
          if (action === 'uninstall' && status.links.some(link => link.id === fields.id && link.state === 'missing')) {
            if (status.pathWarning)
              setFeedback({ area, error: true, text: chineseError(status.pathWarning), en: status.pathWarning })
            else setFeedback({ area, success: true, text: '卸载成功', en: 'Uninstalled' })
          }
          if (action === 'token') await copy(token, '令牌', 'Token', area)
          if (action === 'rotate')
            setFeedback({
              text: '新令牌已生成，请更新使用旧令牌的客户端并重连。',
              en: 'New token generated. Update clients using the old token and reconnect.',
            })
          if (
            action === 'install' &&
            status.links.some((link) => link.id === fields.id && link.state === 'linked')
          ) {
            if (status.pathWarning)
              setFeedback({ area, error: true, text: chineseError(status.pathWarning), en: status.pathWarning })
            else setFeedback({ area, success: true, text: '安装成功', en: 'Installed' })
          }
        } catch (error) {
          if (action === 'start' && error.code === 'EADDRINUSE') {
            setFeedback({
              error: true,
              text: `端口 ${fields.port} 已被占用。` + (data.url ? `服务仍在使用 ${data.port}。` : '') +
                '请换一个端口，或点击「随机端口」。',
              en: `Port ${fields.port} is in use. ` + (data.url ? `The service is still on port ${data.port}. ` : '') +
                'Enter a different port or click “Random port”.',
            })
          } else {
            if (action === 'savePreferences' && error.message === 'Preferences changed. Reload preferences and try again.') {
              setPrefConflict(true)
            }
            setFeedback({ area, error: true, text: chineseError(error.message), en: error.message })
          }
          // 保存失败时服务可能已停止，重新核实监听状态。
          if (action !== 'status') {
            try {
              setData(await request('status'))
            } catch {
              setData(null)
            }
          } else setData(null)
        } finally {
          setBusy(false)
        }
      }
      useEffect(() => {
        void run('status')
      }, [])

      const button = (text, onClick, disabled = false, props = {}) =>
        h('button', { type: 'button', onClick, disabled: busy || disabled, ...props }, text)
      const refresh = button(tr('刷新', 'Refresh'), () => { setDraft(null); run('status') })
      const message =
        feedback &&
        h(
          'div',
          {
            role: feedback.error ? 'alert' : 'status',
            className: 'wp-feedback' + (feedback.error ? ' wp-error' : feedback.copied ? ' wp-ok' : ''),
          },
          tr(feedback.text, feedback.en),
        )
      const banner = !bannerFailed && h('img', {
        className: 'wp-banner',
        src: '/api/whaleport/banner',
        alt: '',
        onError: () => setBannerFailed(true),
      })
      if (!data)
        return h(
          'div',
          { className: 'wp-settings' },
          h('style', null, css),
          banner,
          busy ? tr('读取设置中…', 'Loading settings…') : refresh,
          message,
        )

      const { url, port, enabled, error, links, connection, nodePath } = data
      const { titlePrefixEnabled = true, titlePrefixParts = ['whaleport'] } = data
      const { preferencesWritable = false, preferencesPath = '', preferences: prefState = null } = data
      const prefNormalized = prefDraft.replace(/\r\n?/g, '\n')
      const prefBytes = new TextEncoder().encode(prefNormalized).length
      const prefChars = Array.from(prefNormalized).length
      const prefMaxBytes = 16384
      const prefWarnBytes = 4096
      const prefPercent = Math.min(999, Math.ceil((prefBytes / prefMaxBytes) * 100))
      const prefTooLarge = prefBytes > prefMaxBytes
      const prefLong = !prefTooLarge && prefBytes > prefWarnBytes
      const prefError = prefState?.error
      const prefCanSave = !prefTooLarge && (prefDirty || (prefConflict && prefLoaded)) && !(prefError && !prefDirty)
      const prefCanClear = Boolean(prefState?.version || prefDraft.trim()) && !prefError
      const prefPlaceholder = tr(
        '示例：\n- 说“让大肥鱼去干”时，默认使用 zai-coding-cn/glm-5.4（effort: max）。\n- 独立评审时新开会话，不复用实施会话。\n- 仅要求交给 DSH 时确认送达即可，明确要求跟进时再持续等待。',
        'Example:\n- Default to zai-coding-cn/glm-5.4 (effort: max) when asked to delegate to DSH.\n- Start a fresh session for independent reviews.\n- Confirm delivery without waiting unless follow-up is requested.',
      )
      const prefixOptions = [
        ['whaleport', 'WPort', '[WPort]'],
        ['client', tr('客户端', 'Client'), '[Codex]'],
        ['tool', tr('接入方式', 'Method'), '[CLI]'],
      ]
      const preview = prefixOptions.filter(([id]) => titlePrefixParts.includes(id)).map(([, , tag]) => tag).join('')
      const changePrefix = (enabled, parts = titlePrefixParts) =>
        run('titlePrefix', { titlePrefixEnabled: enabled, titlePrefixParts: parts }, 'titlePrefix')
      const togglePart = id => {
        const parts = prefixOptions.map(([part]) => part).filter(part => titlePrefixParts.includes(part) !== (part === id))
        return parts.length ? changePrefix(true, parts) : changePrefix(false)
      }
      const value = draft ?? String(port)
      const valid = /^\d+$/.test(value) && Number(value) > 0 && Number(value) <= 65535
      const canApply = valid && (!url || Number(value) !== port)
      const applyPort = () => run('start', { port: Number(value) })
      const details = (title, ...children) =>
        h('details', null, h('summary', null, title), ...children)
      const [cli, cliSkill, mcpSkill, httpSkill] = links
      const windows = cli.target.endsWith('.cmd')
      const displayPath = path => {
        const separator = windows ? '\\' : '/'
        const prefix = data.home && data.home + separator
        const label = prefix && path.startsWith(prefix)
          ? (windows ? '%USERPROFILE%\\' : '~/') + path.slice(prefix.length)
          : path
        return h('code', { title: path }, label)
      }
      const quote = (path) => "'" + (windows
        ? path.replace(/['‘’‚‛]/g, "$&$&")
        : path.replaceAll("'", "'\\''")) + "'"
      const launcher = nodePath && (windows ? '& ' : '') + quote(nodePath) + ' ' + quote(cli.source)
      const profile = data.profile || 'desktop'
      const label = profile === 'desktop' ? 'Desktop' : profile === 'web' ? 'Web' : profile
      const args = [cli.source, 'mcp', '--profile', profile]
      const stdio = nodePath && { command: nodePath, args }
      const runtimeUnavailable = profile === 'desktop'
        ? tr('找不到 DSH 内置 Node.js，请检查 DSH Desktop 的安装。',
            'DSH’s bundled Node.js is unavailable. Check your DSH Desktop installation.')
        : tr('找不到启动 DSH 的 Node.js，请检查运行时路径。', 'Cannot locate the Node.js runtime used to start DSH.')
      const tokenBroken = error === 'Cannot read the connection settings. Start the service to rebuild them, then update client tokens.'
      const installRow = (link, description) => {
        const { id, state, source, target } = link
        const installed = state === 'linked'
        const isCli = id === 'cli'
        const conflict = state === 'conflict'
        const installDisabled = isCli && !nodePath
        const parent = target.replace(/[\\/][^\\/]+$/, '')
        const command = isCli
          ? launcher && launcher + ' install cli'
          : windows
            ? `New-Item -ItemType Directory -Force -Path ${quote(parent)} | Out-Null; New-Item -ItemType Junction -Path ${quote(target)} -Target ${quote(source)}`
            : `mkdir -p ${quote(parent)} && ln -s ${quote(source)} ${quote(target)}`
        const detailsTitle = conflict
          ? tr('排查路径冲突', 'Resolve path conflict')
          : installed
            ? isCli
              ? tr('手动重装或检查连接', 'Reinstall or check connection')
              : tr('安装到其他客户端', 'Install for another client')
            : tr('其他安装方式', 'Other installation methods')
        return h('div', { className: 'wp-block', 'data-component': id },
          row(
            h('strong', null, names[id]),
            h('div', { className: 'wp-actions' },
              feedback?.area === id && feedback.success
                ? h('span', { className: 'wp-success wp-ok', role: 'status' },
                    h('span', { 'aria-hidden': true }, '✓ '), tr(feedback.text, feedback.en))
                : states[state] && h('span', { className: installed ? 'wp-ok' : 'wp-error' }, states[state]),
              confirm === id
                ? row(
                    button(tr('取消', 'Cancel'), () => setConfirm(false)),
                    button(installed ? tr('确认卸载', 'Confirm uninstall') : tr('确认安装', 'Confirm install'),
                      () => run(installed ? 'uninstall' : 'install', { id }),
                      conflict || (!installed && installDisabled), { className: 'wp-primary' }),
                  )
                : button(installed ? tr('卸载', 'Uninstall') : tr('安装', 'Install'),
                    () => { setFeedback(null); setConfirm(id) },
                    conflict || (!installed && installDisabled),
                    { ...(installed ? {} : { className: 'wp-primary' }),
                      'aria-label': (installed ? tr('卸载 ', 'Uninstall ') : tr('安装 ', 'Install ')) + names[id] }),
            ),
          ),
          isCli
            ? note(tr('在终端提供 whaleport 命令，无需额外安装 Node.js。',
                'Adds the whaleport command to your terminal without needing a separate Node.js install.'))
            : note(description),
          note(tr('安装位置 ', 'Install path '), displayPath(target)),
          note(isCli
            ? tr('适用于大部分终端环境的通用路径；此处仅检测该位置的安装状态。',
                'Standard path for most terminal setups. Status here only checks this location.')
            : tr('适用于大部分 AI 客户端的通用 Skill 目录；此处仅检测该位置的安装状态。',
                'Shared Skills directory used by most AI clients. Status here only checks this location.')),
          isCli && installed && note(windows
            ? tr('如找不到 whaleport，请新开一个终端窗口。若仍找不到，请检查用户 PATH 中是否包含上述目录。',
                'Can’t find whaleport? Open a new terminal. If that doesn’t help, check that the folder above is on your user PATH.')
            : tr('如终端提示找不到 whaleport，请将 ~/.local/bin 加入 PATH。',
                'If whaleport isn’t found in your terminal, add ~/.local/bin to PATH.')),
          isCli && !nodePath && warning(runtimeUnavailable),
          conflict && warning(tr('请检查上面的路径，然后点击「刷新」。', 'Check the path above, then click “Refresh”.')),
          confirm === id && note(installed
            ? (isCli
                ? (windows
                    ? tr('将移除共享的 whaleport 命令，其他 DSH 实例也会受影响。若所在目录已空，会同时从用户 PATH 移除。',
                        'Removes the shared whaleport command for all DSH instances. If its folder becomes empty, it will also be removed from your user PATH.')
                    : tr('将移除共享的 whaleport 命令，其他 DSH 实例也将无法通过该命令调用。', 'This will remove the shared whaleport command. Other DSH instances will also lose access to it.'))
                : tr('将移除共享的 Skill 链接，使用该目录的其他助手也会受到影响。插件本身不受影响。', 'This will remove the shared Skill link. Other assistants using this directory will also be affected. The plugin itself is unaffected.'))
            : (isCli
                ? (windows
                    ? tr('将写入命令文件，并自动把所在目录加入用户 PATH（新开终端生效）。',
                        'Writes the launcher file and adds its folder to your user PATH (takes effect in new terminals).')
                    : tr('将写入上面的命令文件。', 'This will write the command launcher above.'))
                : tr('将在上述位置创建 Skill 链接。', 'This will create the Skill link above.'))),
          details(detailsTitle,
            !conflict && (!installed || isCli) && h('div', { className: 'wp-install-option' },
              note(windows
                ? tr('手动安装：在 PowerShell 运行命令', 'Manual install: run the command in PowerShell')
                : tr('手动安装：在终端运行命令', 'Manual install: run the command in your terminal')),
              button(tr('复制安装命令', 'Copy install command'),
                () => copy(command, '安装命令', 'Install command', id), !command)),
            h('div', { className: 'wp-install-option' },
              note(conflict
                ? tr('AI 排查：发给助手，帮你排查路径冲突', 'AI troubleshooting: paste to your assistant to diagnose the path conflict')
                : isCli
                  ? installed
                    ? tr('AI 检查：发给助手，测试 CLI 能否连上 DSH', 'AI check: paste to your assistant to verify the CLI connection')
                    : tr('AI 代装：发给助手，帮你安装并测试连接', 'AI install: paste to your assistant to install and verify')
                  : tr('AI 代装：发给助手，不支持通用目录时帮你适配',
                      'AI install: paste to your assistant to install and adapt if needed')),
              button(tr('复制给 AI', 'Copy instructions for AI'),
                () => copy(installPrompt(link, command, windows, tr, profile), ' AI 指令', 'AI instructions', id), isCli && !conflict && !nodePath)),
            note(tr('通过手动或 AI 代装完成后，点击「刷新」或重新打开设置即可更新状态（仅检测上方安装位置）。',
              'After manual or AI installation, click “Refresh” or reopen Settings to update status (only the install path above is checked).')),
          ),
          feedback?.area === id && !feedback.success && message,
        )
      }
      const options = () => {
        const http = mode === 'Streamable HTTP'
        const { config, prompt } = mcpAccess(url, http, stdio, tr)
        const area = 'mcp'
        return h('div', null,
          !http && !nodePath && warning(runtimeUnavailable),
          http
            ? url
              ? note(tr('通过本机地址连接，包含访问令牌，请复制后直接粘贴到客户端设置；如需让 AI 自动配置，请切回 stdio。',
                  'Connects over local HTTP with an access token. Copy and paste it into your client settings, or switch to stdio for AI-assisted setup.'))
              : note(tr('请先启动上方服务，再获取连接配置。', 'Start the service above to get the connection configuration.'))
            : note(tr('推荐。由客户端直接启动，无需手动配置令牌，支持让 AI 助手自动配置。',
                'Recommended. The client starts it directly. No manual token setup is needed. AI-assisted setup is supported.')),
          row(
            !http && button(tr('复制给 AI', 'Copy instructions for AI'),
              () => copy(prompt, ' AI 指令', 'AI instructions', area), !prompt),
            button(tr('复制配置', 'Copy configuration'),
              () => http ? run('copyHttp') : copy(config, '配置', 'Configuration', area), !config),
          ),
          config && h('details', { key: mode },
            h('summary', null, tr('查看配置 JSON', 'View configuration JSON')),
            http && note(tr('预览已隐藏令牌，点击「复制配置」时会自动填入。',
              'Token is hidden in the preview and filled in automatically when copied.')),
            h('pre', null, config)),
          feedback?.area === area && message,
        )
      }
      const address = (label, text) =>
        row(
          h('span', null, label),
          code(text),
          button(
            tr('复制地址', 'Copy address'),
            () => copy(text, '地址', 'Address'),
            false,
            {
              'aria-label': tr('复制 ' + label + ' 地址', 'Copy ' + label + ' address'),
            },
          ),
        )
      const tabs = [['cli', tr('命令行 (CLI)', 'Command line (CLI)')], ['mcp', 'MCP'], ['http', 'HTTP API']]
      const selectTab = id => {
        if (tab === id) return
        setTab(id)
        if (confirm && names[confirm]) setConfirm(false)
        if (feedback?.area) setFeedback(null)
      }
      const tabKey = (event, index) => {
        const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 }[event.key]
        if (next === undefined) return
        event.preventDefault()
        const position = (next + tabs.length) % tabs.length
        event.currentTarget.parentElement.children[position].focus()
        selectTab(tabs[position][0])
      }
      const api = () => {
        const exampleCurl = url && `curl -X POST ${url}/v1/workspaces \\\n  -H "Authorization: Bearer <TOKEN>" \\\n  -H "Content-Type: application/json" \\\n  -d '{}'`
        return h('div', null,
          note(tr('适合在本地脚本或自己的程序里，直接通过 HTTP 接口找大肥鱼干活。',
            'Hand off tasks to DSH over local HTTP from your own scripts or apps.')),
          url ? h('div', { className: 'wp-api-row' },
            tr('接口地址', 'Base URL'), code(url + '/v1'),
            button(tr('复制地址', 'Copy address'), () => copy(url + '/v1', '地址', 'Address', 'http')))
            : note(tr('启动上方服务后即可查看接口地址和调用示例。', 'Start the service above to view the base URL and example.')),
          h('div', { className: 'wp-api-row' },
            tr('请求认证', 'Auth'), code('Bearer Token'),
            button(tr('复制令牌', 'Copy token'), () => run('token', undefined, 'http'), tokenBroken)),
          exampleCurl && details(tr('调用示例', 'Example request'),
            note(tr('查询工作区，将 <TOKEN> 替换为你的访问令牌。', 'List workspaces. Replace <TOKEN> with your access token.')),
            h('pre', null, exampleCurl),
            row(button(tr('复制示例', 'Copy example'), () => copy(exampleCurl, '示例', 'Example', 'http')))),
          feedback?.area === 'http' && message,
          details(tr('接口列表', 'API endpoints'),
            note(tr('向接口地址追加 /操作名，使用 POST 发送 JSON 对象。方括号表示可选参数，configure 至少传一项。',
              'Append /operation to the base URL and send a JSON object via POST. Brackets indicate optional fields; configure requires at least one.')),
            h('div', { className: 'wp-api-doc' },
              code('workspaces'), tr('查询工作区 · {}', 'List workspaces · {}'),
              code('models'), tr('查询模型 · [provider]', 'List models · [provider]'),
              code('permissions'), tr('查询权限预设 · [sessionId]', 'List permission presets · [sessionId]'),
              code('sessions'), tr('查询会话 · [cwd | workspaceId], [query], [limit]', 'List sessions · [cwd | workspaceId], [query], [limit]'),
              code('dispatch'), tr('新建会话', 'Start a session') + ' · cwd | workspaceId, model, prompt, [effort], [permission], [title], [client], [interactionMode], [autoHandoff]',
              code('resume'), tr('续用会话', 'Continue a session') + ' · sessionId, prompt, [model], [effort], [permission], [title], [client], [interactionMode], [autoHandoff], [mode]',
              code('configure'), tr('运行态改配置', 'Change settings at runtime') + ' · sessionId, [permission], [interactionMode], [autoHandoff], [model], [effort]',
              code('stop'), tr('停止当前回合与子代理', 'Stop the active turn and subagents') + ' · sessionId, [agentId]',
              code('respond'), tr('回复交互', 'Respond to input') + ' · sessionId, interactionId | callId, decision | answers | selected/custom | approve [feedback] | cancel | handoffToDesktop',
              code('status'), tr('查询状态', 'Check status') + ' · sessionId',
              code('progress'), tr('查看最新进展', 'Read recent steps') + ' · sessionId, [limit], [agentId], [sinceCursor]',
              code('wait'), tr('等待完成', 'Wait for completion') + tr(' · sessionId, [timeoutMs]，单次最长 30 分钟', ' · sessionId, [timeoutMs], up to 30 minutes per request'),
              code('result'), tr('读取结果', 'Read the result') + ' · sessionId',
              code('preferences'), tr('读取调用偏好 · {}', 'Read dispatch preferences · {}'),
              code('setPreferences'), tr('更新或清空调用偏好', 'Update or clear dispatch preferences') + ' · content, expectedVersion'),
            note(tr('完整示例、状态码与错误处理见插件 README 中的 HTTP API 手册。',
              'See the HTTP API guide in the plugin README for full examples, status codes, and troubleshooting.'))),
          installRow(httpSkill, tr('教 AI 助手直接通过本机 HTTP 接口找大肥鱼干活。',
            'Teaches AI assistants to send tasks to DSH over the local HTTP API.')),
        )
      }
      return h(
        'div',
        { className: 'wp-settings' },
        h('style', null, css),
        banner,
        h(
          'section',
          null,
          row(
            h('strong', null, tr('服务', 'Service')),
            code(label),
            h(
              'span',
              { className: url ? 'wp-ok' : '' },
              url
                ? tr('● 运行中', '● Running')
                : enabled
                  ? tr('未能启动', 'Failed to start')
                  : tr('已停止', 'Stopped'),
            ),
            refresh,
          ),
          h(
            'div',
            { className: 'wp-block' },
            row(
              h(
                'label',
                null,
                tr('端口', 'Port'),
                h('input', {
                  type: 'number',
                  min: 1,
                  max: 65535,
                  value,
                  disabled: busy,
                  onChange: (e) => { setDraft(e.target.value); setFeedback(null) },
                  onKeyDown: (e) => {
                    if (e.key === 'Enter' && !e.repeat && canApply && !busy) applyPort()
                  },
                }),
              ),
              button(tr('随机端口', 'Random port'), () => run('random')),
              button(
                url ? tr('应用', 'Apply') : tr('启动服务', 'Start service'),
                applyPort,
                !canApply,
                { className: 'wp-primary' },
              ),
              enabled && button(url ? tr('停止服务', 'Stop service') : tr('取消自启', 'Cancel auto-start'), () => run('stop')),
            ),
            note(tr('仅允许本机访问。', 'Only accessible from this computer.')),
            url && note(tr(
              '停止服务后，正在执行的任务会继续运行，审批和提问由当前实例的 DSH 界面处理。',
              'Stopping the service lets running tasks continue. Approvals and questions will be handled in the DSH interface for this instance.',
            )),
            url && data.previousPort && note(tr(
              `端口 ${data.previousPort} 已被占用，服务已改用 ${port}。请更新手动填写的连接地址。`,
              `Port ${data.previousPort} was in use. The service switched to ${port}. Update any addresses you entered manually.`,
            )),
            !valid && warning(tr('端口应为 1 到 65535 之间的整数。', 'Enter a whole number from 1 to 65535.')),
            valid && draft !== null &&
              Number(value) !== port &&
              note(
                tr(
                  `当前端口为 ${port}，更改尚未应用。`,
                  `Configured port ${port}. Changes have not been applied.`,
                ),
              ),
            error && warning(tr(chineseError(error), error)),
          ),
          details(tr('连接地址和访问令牌', 'Connection URLs and access token'),
            url && address('HTTP API', url + '/v1'),
            url && address('MCP', url + '/mcp'),
            row(
              h('strong', null, tr('访问令牌', 'Access token')),
              button(tr('复制令牌', 'Copy token'), () => run('token'), tokenBroken),
              confirm !== 'rotate' && button(tr('重新生成', 'Regenerate'), () => setConfirm('rotate')),
            ),
            confirm === 'rotate' &&
              row(
                warning(tr('重新生成后，旧令牌将立即失效，已连接的客户端需要更新令牌。',
                  'The old token will stop working immediately. Update any connected clients.')),
                button(tr('取消', 'Cancel'), () => setConfirm(false)),
                button(tr('确认重新生成', 'Confirm regeneration'), () => run('rotate')),
              ),
            note(tr('连接文件 ', 'Connection file '), displayPath(connection)),
          ),
          feedback && !feedback.area && message,
        ),
        h('section', null,
          row(
            h('strong', null, tr('会话标题', 'Session titles')),
            button(tr('标题前缀', 'Title prefix'),
              () => changePrefix(!titlePrefixEnabled), tokenBroken, {
                role: 'switch', 'aria-checked': titlePrefixEnabled, className: 'wp-switch',
              })),
          titlePrefixEnabled && h('div', { className: 'wp-parts', role: 'group', 'aria-label': tr('前缀组成', 'Prefix parts') },
            ...prefixOptions.map(([id, label]) => button(label, () => togglePart(id), tokenBroken, {
              'aria-pressed': titlePrefixParts.includes(id),
            }))),
          titlePrefixEnabled && note(tr(
            `前缀顺序固定为「WPort → 客户端 → 接入方式」。当前示例：${preview} 任务。勾选「客户端」时，新建会话或修改标题须提供客户端短名。`,
            `Order: WPort → Client → Method. Preview: ${preview} Task. When Client is selected, new sessions and explicit title updates require a short client name.`)),
          feedback?.area === 'titlePrefix' && message,
        ),
        h('section', { 'data-section': 'preferences' },
          row(
            h('strong', null, tr('调用偏好', 'Dispatch preferences')),
            button(
              tr('允许通过当前实例修改', 'Allow external edits via this instance'),
              () => run('preferencesWritable', { preferencesWritable: !preferencesWritable }, 'preferences'),
              tokenBroken,
              { role: 'switch', 'aria-checked': preferencesWritable, className: 'wp-switch' },
            ),
          ),
          note(tr(
            '调用偏好由本机所有 WhalePort 实例共享。关闭后，仅禁止通过当前实例的 CLI、MCP 和 HTTP API 修改，其他实例的设置不受影响。',
            'Dispatch preferences are shared across all WhalePort instances on this computer. Turning this off only blocks CLI, MCP, and HTTP API edits through this instance; other instances are unaffected.',
          )),
          prefError && warning(tr(chineseError(prefError), prefError)),
          h('textarea', {
            className: 'wp-pref-text',
            value: prefDraft,
            placeholder: prefPlaceholder,
            disabled: busy,
            'aria-label': tr('调用偏好正文', 'Dispatch preferences content'),
            onChange: (e) => {
              setPrefDraft(e.target.value)
              updatePrefDirty(true)
              if (feedback?.area === 'preferences') setFeedback(null)
            },
          }),
          row(
            h('span', { className: prefTooLarge ? 'wp-error' : 'wp-note', 'data-pref-bytes': prefBytes },
              tr(`${prefChars} 字`, `${prefChars} ${prefChars === 1 ? 'char' : 'chars'}`) +
              (prefDirty ? tr(' · 未保存', ' · Unsaved') : '')),
            h('div', { className: 'wp-actions' },
              (prefConflict || prefDirty) && button(
                tr('重新加载最新偏好', 'Reload latest'),
                () => run('reloadPreferences', undefined, 'preferences'),
              ),
              button(
                tr('清空', 'Clear'),
                () => run('savePreferences', { content: '', expectedVersion: prefBaseVersion }, 'preferences'),
                !prefCanClear,
              ),
              button(
                tr('保存', 'Save'),
                () => run('savePreferences', { content: prefDraft, expectedVersion: prefBaseVersion }, 'preferences'),
                !prefCanSave,
                { className: 'wp-primary' },
              ),
            ),
          ),
          prefLong && h('div', { className: 'wp-warn' }, tr(
            `内容偏长（已用 ${prefPercent}%），会增加每次调度的上下文开销。`,
            `Preferences are getting long (${prefPercent}% used) and add context overhead to each dispatch.`,
          )),
          prefTooLarge && warning(tr(
            '已超出上限（约 5,400 汉字），请精简后再保存。',
            'Exceeds the limit (about 5,400 CJK chars / 16 KiB). Shorten before saving.',
          )),
          preferencesPath && note(tr('偏好文件 ', 'Preferences file '), displayPath(preferencesPath)),
          feedback?.area === 'preferences' && message,
        ),
        h('section', null,
          row(
            h('strong', { id: 'wp-access' }, tr('接入方式', 'Connection methods')),
            button(tr('刷新', 'Refresh'), () => run('status')),
          ),
          h('div', { className: 'wp-segments', role: 'tablist', 'aria-labelledby': 'wp-access' },
            ...tabs.map(([id, label], index) => button(label, () => selectTab(id), false, {
              id: 'wp-tab-' + id, role: 'tab', 'aria-selected': tab === id, 'aria-controls': 'wp-panel',
              tabIndex: tab === id ? 0 : -1, onKeyDown: event => tabKey(event, index),
            }))),
          h('div', { id: 'wp-panel', role: 'tabpanel', 'aria-labelledby': 'wp-tab-' + tab, key: tab },
            tab === 'cli' && note(tr('推荐。装好后能在终端直接运行 whaleport，也能让其他 AI 助手通过命令找大肥鱼干活。',
              'Recommended. Run whaleport in your terminal, or let AI assistants hand off tasks to DSH via CLI.')),
            tab === 'cli' && installRow(cli),
            tab === 'cli' && installRow(cliSkill, tr('教 AI 助手用 whaleport 命令找大肥鱼派活、看进度和拿结果。',
              'Teaches AI assistants to send tasks, check progress, and collect results with whaleport.')),
            tab === 'mcp' && note(tr('让 Claude Code、Cursor、Codex 等支持 MCP 的客户端直接找大肥鱼干活。',
              'Let MCP clients like Claude Code, Cursor, and Codex hand off tasks to DSH directly.')),
            tab === 'mcp' && row(
              h('strong', null, tr('传输方式', 'Transport')),
              h('div', { className: 'wp-segments', role: 'group', 'aria-label': tr('传输方式', 'Transport') },
                ...['stdio', 'Streamable HTTP'].map(item =>
                  button(item, () => { setMode(item); setFeedback(null) }, false, { 'aria-pressed': item === mode })))),
            tab === 'mcp' && options(),
            tab === 'mcp' && installRow(mcpSkill, tr('教 AI 助手顺手用 MCP 工具找大肥鱼派活、等结果。',
              'Teaches AI assistants to send tasks and wait for results with the MCP tools.')),
            tab === 'http' && api(),
          ),
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.on('locale/change', ({ active }) => {
          for (const update of listeners) update(isChinese(active))
        })
        ctx.slots.inject('plugins.bundle.config', () =>
          ctx.slots.register(
            { name: 'plugins.bundle.config', key: PACKAGE_NAME },
            (ownerProps = {}) => (ownerProps?.view === 'summary' ? null : h(Settings, ownerProps)),
          ),
        )
      },
    }
  },
})
