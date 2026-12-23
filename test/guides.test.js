import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tools, validate } from '../src/tools.js'

const read = (path) => readFileSync(path, 'utf8')

test('CLI 帮助和 MCP 参数说明使用英文并覆盖全部工具', () => {
  const help = execFileSync(process.execPath, ['bin/whaleport.mjs', '--help'], { encoding: 'utf8' })
  assert.doesNotMatch(help, /\p{Script=Han}/u)
  for (const tool of tools) {
    assert.ok(help.includes(tool.name))
    assert.doesNotMatch(JSON.stringify(tool), /\p{Script=Han}/u)
  }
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

test('双语指南同步 13 个操作、运行态控制、自动转交、进展查看、模型热改与错误透传', () => {
  const names = tools.map((t) => t.name)
  assert.equal(names.length, 13)
  for (const suffix of ['.md', '.en.md']) {
    const zh = suffix === '.md'
    const readme = read('README' + suffix)
    assert.match(readme, zh ? /13 个核心操作/ : /thirteen operations/)
    assert.doesNotMatch(readme, /9 个核心操作|12 个核心操作|nine operations|twelve operations/)
    for (const name of names) assert.ok(readme.includes(name), 'README' + suffix + ' ' + name)
    for (const term of ['autoHandoff', '--until-done', 'runtimeErrors', 'providerRetryAfterMs', 'profile', 'activeSubagents',
      'selection', 'external', zh ? '60 秒' : '60 seconds'])
      assert.ok(readme.includes(term), 'README' + suffix + ' ' + term)
    for (const file of ['docs/CLI', 'docs/HTTP-API', 'docs/MCP']) {
      const guide = read(file + suffix)
      for (const name of names) assert.ok(guide.includes(name), file + suffix + ' ' + name)
      for (const term of ['autoHandoff', 'runtimeErrors', 'providerRetryAfterMs', 'alreadyIdle', 'handedOffCount', 'profile',
        'progress', 'activeSubagents', 'selection', 'external', 'truncated'])
        assert.ok(guide.includes(term), file + suffix + ' ' + term)
      assert.doesNotMatch(guide, zh ? /九个操作|十二个操作|共 9 个工具|共 12 个工具/ : /Nine operations|nine tools|Twelve operations|twelve tools|all 12 tools/)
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
    assert.match(skill, /only on the user's explicit decision/)
    assert.match(skill, /same-step retry/)
    assert.match(skill, /cannot guarantee/)
    assert.match(flows, /activeSubagents/)
    assert.match(flows, kind === 'cli' ? /--since-cursor/ : /sinceCursor/)
    assert.match(flows, /queued message/)
  }
  // 退出码 2 与只读说明对齐 docs/CLI：不再限定 running，并注明含 stop/configure 快照。
  const commands = read('skills/whaleport-cli/references/commands.md')
  const exit2 = commands.split('\n').find((line) => line.startsWith('| 2 |'))
  assert.match(exit2, /`stop` and `configure`/)
  assert.match(exit2, /regardless of `status`/)
  assert.doesNotMatch(commands, /`running` result with/)
  assert.match(commands, /`sessions` and `progress` are read-only/)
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
