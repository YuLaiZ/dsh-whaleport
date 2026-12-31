import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tools, validate } from '../src/tools.js'

const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')

test('CLI 帮助和 MCP 参数说明使用英文并覆盖全部工具', () => {
  const help = execFileSync(process.execPath, ['bin/whaleport.mjs', '--help'], { encoding: 'utf8' })
  assert.doesNotMatch(help, /\p{Script=Han}/u)
  assert.match(help, /never exceed the caller session's own permission/)
  assert.match(help, /never allow actions exceeding the caller session's own permission/)
  assert.match(help, /never approve a permission upgrade exceeding the caller session's own permission/)
  for (const tool of tools) {
    assert.ok(help.includes(tool.name))
    assert.doesNotMatch(JSON.stringify(tool), /\p{Script=Han}/u)
  }
  const byName = new Map(tools.map((tool) => [tool.name, tool]))
  assert.match(byName.get('dispatch').inputSchema.properties.permission.description, /caller session's own permission/)
  assert.match(byName.get('dispatch').inputSchema.properties.permission.description, /requiresConfirmation: true/)
  assert.match(byName.get('permissions').description, /requiresConfirmation: true/)
  assert.match(byName.get('respond').description, /caller session's own permission/)
  assert.match(byName.get('respond').inputSchema.properties.decision.description, /caller session's own permission/)
  assert.match(byName.get('respond').inputSchema.properties.approve.description, /caller session's own permission/)
})

test('三套 Skill 各自包含全部引用，HTTP 和 MCP 参数示例符合工具契约且换行正确', () => {
  for (const kind of ['cli', 'mcp', 'http']) {
    const dir = 'skills/whaleport-' + kind
    const main = read(dir + '/SKILL.md')
    const description = main.split('\n')[2]
    for (const term of ['DSH', 'DeepSeek Harness', '大肥鱼', 'WhalePort', '大肥鱼码头'])
      assert.ok(description.includes(term))
    assert.match(main, /do not silently fall back/)
    const refs = [...main.matchAll(/\]\((references\/[^)]+)\)/g)].map(([, link]) => read(dir + '/' + link))
    assert.equal(refs.length, 3)
    const content = [main, ...refs].join('\n')
    assert.doesNotMatch(content, /are not cancelled by `stop`/)
    assert.doesNotMatch(main, /Use `resume` only to add an instruction to an existing idle conversation/)
    for (const { name } of tools) assert.ok(content.includes(name))
    if (kind !== 'cli') {
      const seen = new Set()
      for (const [, name, body] of content.matchAll(/^### (\w+)\n\n```json\n([^\x60]+)\n```/gm)) {
        const args = JSON.parse(body)
        validate(name, args)
        if (name === 'dispatch') assert.ok(args.prompt.includes('\n'))
        seen.add(name)
      }
      assert.deepEqual(seen, new Set(tools.map((t) => t.name)))
    }
  }
})

test('双语指南同步 15 个操作、运行态控制、自动转交、进展查看、模型热改与错误透传', () => {
  const names = tools.map((t) => t.name)
  assert.equal(names.length, 15)
  for (const suffix of ['.md', '.en.md']) {
    const zh = suffix === '.md'
    const readme = read('README' + suffix)
    assert.match(readme, zh ? /15 个核心操作/ : /fifteen operations/)
    assert.doesNotMatch(readme, /9 个核心操作|12 个核心操作|13 个核心操作|nine operations|twelve operations|thirteen operations/)
    for (const name of names) assert.ok(readme.includes(name), 'README' + suffix + ' ' + name)
    for (const term of ['autoHandoff', '--until-done', 'runtimeErrors', 'providerRetryAfterMs', 'profile', 'activeSubagents',
      'selection', 'external', 'preferencesVersion', 'preferencesError', zh ? '60 秒' : '60 seconds',
      zh ? '调用方当前会话权限' : "caller session's own permission", 'requiresConfirmation'])
      assert.ok(readme.includes(term), 'README' + suffix + ' ' + term)
    for (const file of ['docs/CLI', 'docs/HTTP-API', 'docs/MCP']) {
      const guide = read(file + suffix)
      for (const name of names) assert.ok(guide.includes(name), file + suffix + ' ' + name)
      for (const term of ['autoHandoff', 'runtimeErrors', 'providerRetryAfterMs', 'alreadyIdle', 'stoppedChildren', 'handedOffCount', 'profile',
        'progress', 'activeSubagents', 'selection', 'external', 'truncated',
        zh ? '调用方当前会话权限' : "caller session's own permission", 'requiresConfirmation'])
        assert.ok(guide.includes(term), file + suffix + ' ' + term)
      assert.doesNotMatch(guide, zh ? /九个操作|十二个操作|十三个操作|共 9 个工具|共 12 个工具|共 13 个工具/ : /Nine operations|nine tools|Twelve operations|twelve tools|all 12 tools|Thirteen operations|all 13 tools/)
    }
    const cli = read('docs/CLI' + suffix)
    for (const term of ['--auto-handoff', '--no-auto-handoff', '--until-done', '--agent', '--since-cursor',
      zh ? '86400000' : '86,400,000'])
      assert.ok(cli.includes(term), 'docs/CLI' + suffix + ' ' + term)
    const http = read('docs/HTTP-API' + suffix)
    for (const term of ['message', 'code', 'status', 'providerRetryAfterMs', 'requestId', 'offloadImages'])
      assert.ok(http.includes(term), 'docs/HTTP-API' + suffix + ' error.' + term)
  }
})

test('三套 Skill 与 CLI 参考覆盖进展查看、模型热改与已转交旧审批的接管规则', () => {
  for (const kind of ['cli', 'mcp', 'http']) {
    const dir = 'skills/whaleport-' + kind
    const skill = read(dir + '/SKILL.md')
    const flows = read(dir + '/references/session-workflows.md')
    for (const text of [skill, flows]) {
      assert.match(text, /## Take over a handed-off approval/)
      assert.match(text, /accepted: true/)
      assert.match(text, /occupiedSlots > 0/)
      assert.match(text, /progress/)
    }
    // 核心规则在 SKILL.md，详细步骤在 session-workflows.md；红线与 selection 语义保持不变。
    assert.match(skill, /Match the caller's workspace/)
    assert.match(skill, /parent workspace/)
    assert.match(skill, /Never grant DSH more authority than the caller agent's own current session has/)
    assert.match(skill, /without asking first/)
    assert.match(skill, /permissions\.defaultPreset/)
    assert.match(skill, /requiresConfirmation: true/)
    assert.match(skill, /dispatch`, `resume` and `configure`/)
    assert.match(skill, /Act within caller authority and task scope/)
    assert.match(skill, /exceeds the caller agent's own current session permissions/)
    assert.match(skill, /raising the caller session's permission/)
    assert.match(skill, /do not relay an approval via `respond` while your session remains restricted/)
    assert.match(skill, /only on the user's explicit decision/)
    assert.match(skill, /steer/)
    assert.match(skill, kind === 'cli' ? /--agent/ : /agentId/)
    assert.match(skill, /same-step retry/)
    assert.match(skill, /cannot guarantee/)
    assert.match(flows, /activeSubagents/)
    assert.match(flows, kind === 'cli' ? /--since-cursor/ : /sinceCursor/)
    assert.match(flows, /queued message/)
    assert.match(flows, /caller session's own permission/)
    const refGuide = read(dir + '/references/' + (kind === 'cli' ? 'commands.md' : kind === 'mcp' ? 'tools.md' : 'operations.md'))
    const refTrouble = read(dir + '/references/' + (kind === 'http' ? 'connection.md' : 'troubleshooting.md'))
    assert.match(refGuide, /caller session's own permission/)
    assert.match(refGuide, /requiresConfirmation: true/)
    assert.match(refTrouble, /caller session's own permission/)
  }
  // 退出码 2 与只读说明对齐 docs/CLI：不再限定 running，并注明含 stop/configure 快照。
  const commands = read('skills/whaleport-cli/references/commands.md')
  const exit2 = commands.split('\n').find((line) => line.startsWith('| 2 |'))
  assert.match(exit2, /`stop` and `configure`/)
  assert.match(exit2, /regardless of `status`/)
  assert.doesNotMatch(commands, /`running` result with/)
  assert.match(commands, /`sessions` and `progress` are read-only/)
})

test('双语手册与三套 Skill 覆盖工作区字段与派发候选规则', () => {
  const docFields = ['workspaceId', 'workspaceAdditionalDirectories', 'sessionCount', 'matchedDirectory']
  for (const suffix of ['.md', '.en.md']) {
    const zh = suffix === '.md'
    const cli = read('docs/CLI' + suffix)
    const http = read('docs/HTTP-API' + suffix)
    const mcp = read('docs/MCP' + suffix)
    assert.match(cli, /\[--cwd DIR \| --workspace-id ID\]/)
    for (const field of docFields) {
      assert.ok(cli.includes('`' + field + '`'), 'docs/CLI' + suffix + ' ' + field)
      assert.ok(http.includes('`' + field + '`'), 'docs/HTTP-API' + suffix + ' ' + field)
      assert.ok(mcp.includes('`' + field + '`'), 'docs/MCP' + suffix + ' ' + field)
    }
    assert.match(http, zh ? /主目录精确匹配/ : /main-exact/)
    assert.match(read('README' + suffix), /workspaceId/)
  }
  for (const kind of ['cli', 'mcp', 'http']) {
    const dir = 'skills/whaleport-' + kind
    const main = read(dir + '/SKILL.md')
    const refs = [...main.matchAll(/\]\((references\/[^)]+)\)/g)].map(([, link]) => read(dir + '/' + link))
    const content = [main, ...refs].join('\n')
    for (const field of ['workspaceId', 'workspaceAdditionalDirectories', 'sessionCount', 'matchedDirectory'])
      assert.ok(content.includes(field), 'skills/whaleport-' + kind + ' ' + field)
    assert.match(main, kind === 'cli' ? /--workspace-id/ : /workspaceId/)
    assert.match(main, /main-exact/)
    assert.doesNotMatch(main, /ends with.*Retry with workspaceId/i)
    assert.match(main, /workspaces` candidates/)
  }
})

test('帮助、双语指南和三套 Skill 说明多实例选择', () => {
  const help = execFileSync(process.execPath, ['bin/whaleport.mjs', '--help'], { encoding: 'utf8' })
  assert.match(help, /--profile <name>/)
  for (const suffix of ['.md', '.en.md']) {
    for (const file of ['README', 'docs/CLI', 'docs/MCP', 'docs/DEVELOPMENT', 'docs/HTTP-API']) {
      const guide = read(file + suffix)
      for (const term of ['Web', 'connection.web.json', '17432', '--profile'])
        assert.ok(guide.includes(term), file + suffix + ' ' + term)
    }
  }
  for (const kind of ['cli', 'mcp', 'http']) {
    const skill = read('skills/whaleport-' + kind + '/SKILL.md')
    assert.match(skill, /desktop.*web/i)
    assert.ok(skill.includes(kind === 'http' ? 'connection.web.json' : '--profile'))
  }
})

test('双语 CLI、HTTP API 与 MCP 手册的参数表覆盖全部 15 个操作及输入字段', () => {
  const cliFlagOf = {
    content: '--content',
    expectedVersion: '--expected-version',
    provider: '--provider',
    sessionId: 'SESSION',
    cwd: '--cwd',
    workspaceId: '--workspace-id',
    query: '--query',
    limit: '--limit',
    model: '--model',
    effort: '--effort',
    permission: '--permission',
    title: '--title',
    client: '--client',
    prompt: '--prompt',
    interactionMode: '--interaction-mode',
    autoHandoff: '--auto-handoff',
    mode: '--steer',
    timeoutMs: '--timeout-ms',
    agentId: '--agent',
    sinceCursor: '--since-cursor',
    interactionId: '--interaction-id',
    callId: '--call-id',
    decision: '--decision',
    answers: '--answers-json',
    selected: '--selected',
    custom: '--custom',
    approve: '--approve',
    feedback: '--feedback',
    cancel: '--cancel',
    handoffToDesktop: '--handoff-to-desktop',
  }
  const sectionOf = (content, name) => {
    const re = new RegExp(`^(?:#{3,4}\\s+[^\\n\`]*\`${name}\`\\s*$|- \\*\\*(?:\`[^\`]+\`\\s*/\\s*)*\`${name}\`)`, 'm')
    const match = re.exec(content)
    assert.ok(match, `missing section for ${name}`)
    const rest = content.slice(match.index)
    const next = rest.slice(match[0].length).search(/\n(?:#{2,4}\s|- \*\*`)/)
    return next < 0 ? rest : rest.slice(0, match[0].length + next)
  }
  const tableKeysOf = (section) => {
    const keys = new Set()
    const lines = section.split('\n')
    let inBody = false
    for (const line of lines) {
      if (!line.startsWith('|')) {
        inBody = false
        continue
      }
      if (/^\|\s*:?-{3,}/.test(line)) {
        inBody = true
        continue
      }
      if (!inBody) continue
      const firstCell = line.split('|')[1] ?? ''
      for (const [, code] of firstCell.matchAll(/`([^`]+)`/g)) {
        const token = code.trim().split(/\s+/)[0]
        if (token) keys.add(token)
      }
    }
    return keys
  }
  for (const suffix of ['.md', '.en.md']) {
    const zh = suffix === '.md'
    const cli = read('docs/CLI' + suffix)
    const http = read('docs/HTTP-API' + suffix)
    const mcp = read('docs/MCP' + suffix)
    const allCliKeys = new Set()
    for (const tool of tools) {
      const cliKeys = tableKeysOf(sectionOf(cli, tool.name))
      for (const key of cliKeys) allCliKeys.add(key)
      const httpKeys = tableKeysOf(sectionOf(http, tool.name))
      const mcpKeys = tableKeysOf(sectionOf(mcp, tool.name))
      for (const prop of Object.keys(tool.inputSchema.properties)) {
        const flag = cliFlagOf[prop]
        assert.ok(flag, `unmapped CLI flag for ${prop}`)
        assert.ok(cliKeys.has(flag), `docs/CLI${suffix} ${tool.name} table missing ${flag}`)
        assert.ok(httpKeys.has(prop), `docs/HTTP-API${suffix} ${tool.name} table missing ${prop}`)
        assert.ok(mcpKeys.has(prop), `docs/MCP${suffix} ${tool.name} table missing ${prop}`)
      }
    }
    for (const flag of ['--wait', '--until-done', '--no-auto-handoff', '--reject-plan', '--stdin']) {
      assert.ok(allCliKeys.has(flag), `docs/CLI${suffix} table missing ${flag}`)
    }
    for (const [label, guide] of [['CLI', cli], ['HTTP-API', http], ['MCP', mcp]]) {
      assert.doesNotMatch(guide, /\|\s*(?:默认强度|Default effort)\s*\|/, `docs/${label}${suffix} stale effort default`)
      assert.match(guide, zh ? /权限题不接受反馈文本/ : /Permission questions do not accept feedback text/,
        `docs/${label}${suffix} missing feedback restriction`)
    }
    for (const field of ['rootSessionId', 'answerableRemotely', 'toolArgumentsPreview', 'multiSelect', 'intent', 'seq', 'time']) {
      assert.ok(http.includes(`\`${field}\``), `docs/HTTP-API${suffix} missing response field ${field}`)
    }
    const receiptSection = http.split(/^#### /m).find((s) => /^(?:接收回执|Dispatch \/ resume receipt)/.test(s)) ?? ''
    assert.match(receiptSection, /^\| `mode` \|/m, `docs/HTTP-API${suffix} receipt table missing mode`)
    // 校验顶部速查表/总览表同步包含 --steer / mode 与 --agent / agentId。
    const cliQuick = cli.split(/^## /m).find((s) => /^(?:命令速查|Command reference)/i.test(s)) ?? ''
    assert.match(cliQuick, /resume SESSION[^\n]*\[--steer\]/, `docs/CLI${suffix} quick ref missing [--steer]`)
    assert.match(cliQuick, /stop SESSION \[--agent CHILD_ID\]/, `docs/CLI${suffix} quick ref missing [--agent CHILD_ID]`)
    const httpOverview = http.match(/^\| `resume` \|[^\n]+$/m)?.[0] ?? ''
    assert.match(httpOverview, /\[mode\]/, `docs/HTTP-API${suffix} overview missing [mode]`)
    const httpStopOverview = http.match(/^\| `stop` \|[^\n]+$/m)?.[0] ?? ''
    assert.match(httpStopOverview, /\[agentId\]/, `docs/HTTP-API${suffix} overview missing [agentId]`)
    const mcpOverview = mcp.match(/^\| `resume` \|[^\n]+$/m)?.[0] ?? ''
    assert.match(mcpOverview, /`mode`/, `docs/MCP${suffix} overview missing mode`)
    const mcpStopOverview = mcp.match(/^\| `stop` \|[^\n]+$/m)?.[0] ?? ''
    assert.match(mcpStopOverview, /`agentId`/, `docs/MCP${suffix} overview missing agentId`)
  }
})

test('三套 Skill 与会话工作流同步新开/复用会话取舍与子代理 prompt 约束', () => {
  const paragraphs = {}
  for (const kind of ['cli', 'mcp', 'http']) {
    const dir = 'skills/whaleport-' + kind
    const skill = read(dir + '/SKILL.md')
    const flows = read(dir + '/references/session-workflows.md')
    // CLI 用 --steer，MCP / HTTP 用 mode: "steer"；三套其余措辞必须一致。
    const steer = kind === 'cli' ? '--steer' : 'mode: "steer"'
    const other = kind === 'cli' ? 'mode: "steer"' : '--steer'
    const before = skill.split('## Before sending\n')[1].split('\n## ')[0]
    const paragraph = before.split('\n\n').find((p) => p.startsWith('**Choose new session vs. resume, and scope subagents.**'))
    assert.ok(paragraph, dir + ' Before sending missing the dispatch/resume paragraph')
    for (const term of ['`dispatch`', '`resume`', 'confirmation bias', 'idle or stopped', 'confirm it is idle', 'drifted', 'heavy', 'no protocol switch', 'nested parallelism', 'write conflicts', steer])
      assert.ok(paragraph.includes(term), dir + ' Before sending missing ' + term)
    assert.ok(!paragraph.includes(other), dir + ' Before sending mixes CLI and JSON steer forms')
    paragraphs[kind] = paragraph.replaceAll(steer, 'steer')
    const section = flows.split('## Choose between dispatch, resume, and subagents\n')[1]?.split('\n## ')[0]
    assert.ok(section, dir + ' missing the dispatch/resume section')
    for (const term of ['`dispatch`', '`resume`', 'confirmation bias', 'topic', 'idle or stopped', 'confirm it is idle', 'drifted', 'heavy', 'compact', 'no protocol switch', 'read-only research', 'multi-module', steer])
      assert.ok(section.includes(term), dir + ' session-workflows missing ' + term)
    assert.ok(!section.includes(other), dir + ' session-workflows mixes CLI and JSON steer forms')
    const prompts = [...section.matchAll(/```text\n([^\n]+)\n```/g)].map(([, body]) => body)
    assert.equal(prompts.length, 2, dir + ' expected two subagent prompt snippets')
    assert.match(prompts[0], /^Do not start subagents\./)
    assert.match(prompts[0], /other sessions/)
    assert.match(prompts[1], /read-only research/)
    assert.match(prompts[1], /subagents must not write files/)
    // 收尾句与「不得为同一任务重复建会话」红线保持不变。
    assert.match(skill, /Use `dispatch` for a new independent task\. Use `resume` to add an instruction to an existing idle conversation/)
    assert.match(flows, /Do not create a new session for the same task/)
  }
  assert.equal(paragraphs.mcp, paragraphs.cli)
  assert.equal(paragraphs.http, paragraphs.cli)
})

test('设置页内置 HTTP API 速查表覆盖全部 15 个操作及输入字段', () => {
  const client = read('src/client.js')
  const start = client.indexOf("className: 'wp-api-doc'")
  assert.ok(start >= 0, 'missing wp-api-doc block in src/client.js')
  const block = client.slice(start, client.indexOf('note(tr(', start))
  const rows = new Map()
  for (const [, name, desc] of block.matchAll(/code\('([a-zA-Z]+)'\),\s*([^\n]+)/g)) rows.set(name, desc)
  assert.equal(rows.size, tools.length)
  for (const tool of tools) {
    const desc = rows.get(tool.name)
    assert.ok(desc, `src/client.js wp-api-doc missing ${tool.name}`)
    for (const prop of Object.keys(tool.inputSchema.properties)) {
      assert.match(desc, new RegExp(`\\b${prop}\\b`), `src/client.js wp-api-doc ${tool.name} missing ${prop}`)
    }
  }
})

test('开发手册、MCP 故障排查与 CLI 快速开始不残留 13 工具数或无条件读取偏好', () => {
  for (const file of ['docs/MCP.en.md', 'docs/DEVELOPMENT.md', 'docs/DEVELOPMENT.en.md', 'skills/whaleport-mcp/SKILL.md', 'skills/whaleport-mcp/references/troubleshooting.md']) {
    const text = read(file)
    assert.doesNotMatch(text, /\b(?:13|thirteen)\s+(?:tools|calls)\b|13[- ]tool|13 个工具|13 工具/i, file + ' still mentions 13 tools')
  }
  const cliSkill = read('skills/whaleport-cli/SKILL.md')
  const quickBlock = cliSkill.split('## Quick start\n')[1]?.split('```sh\n')[1]?.split('\n```')[0] ?? ''
  assert.doesNotMatch(quickBlock, /whaleport preferences/, 'CLI Quick start should not unconditionally call whaleport preferences')
})
