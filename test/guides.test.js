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
