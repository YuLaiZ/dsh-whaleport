import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveComponentPaths, renderShim, editWindowsUserPath, normalizePreferences, preferencesVersionOf } from '../src/local.js'
import { replaceFile } from '../src/index.js'

test('Windows 使用托管 cmd，源为 ESM，三个 Skill 仍安装到用户共享目录', () => {
  const root = String.raw`D:\安装路径\Whale Port`
  const home = String.raw`C:\Users\测试 用户`
  assert.deepEqual(resolveComponentPaths(root, home, 'win32'), {
    cli: [root + String.raw`\bin\whaleport.mjs`, home + String.raw`\.local\bin\whaleport.cmd`],
    'whaleport-cli': [root + String.raw`\skills\whaleport-cli`, home + String.raw`\.agents\skills\whaleport-cli`],
    'whaleport-http': [root + String.raw`\skills\whaleport-http`, home + String.raw`\.agents\skills\whaleport-http`],
    'whaleport-mcp': [root + String.raw`\skills\whaleport-mcp`, home + String.raw`\.agents\skills\whaleport-mcp`],
  })
  const ascii = renderShim('C:\\DSH %Test% & (A)\\node.exe', String.raw`D:\Whale Port\bin\whaleport.mjs`, 'win32')
  assert.equal(ascii, '@echo off\r\nrem whaleport-managed\r\nrem whaleport-shim-version: 1\r\n"C:\\DSH %%Test%% & (A)\\node.exe" "D:\\Whale Port\\bin\\whaleport.mjs" %*\r\n')
  const unicode = renderShim('C:\\DSH %Test% & (A)\\node.exe', root + '\\bin\\whaleport.mjs', 'win32')
  assert.match(unicode, /^@echo off\r\nrem whaleport-managed\r\nrem whaleport-shim-version: 1\r\n/)
  assert.match(unicode, /chcp\.com/)
  assert.match(unicode, /65001/)
  assert.match(unicode, /\^<nul/)
  assert.match(unicode, /<nul >nul 2>nul/)
  assert.match(unicode, /^"C:\\DSH %%Test%% & \(A\)\\node\.exe" "D:\\安装路径\\Whale Port\\bin\\whaleport\.mjs" %\*$/m)
  assert.match(unicode, /endlocal & exit \/b %_wp_ec%/)
})

test('editWindowsUserPath 处理去重、变量保留与移除', () => {
  const user = String.raw`C:\Users\TestUser`
  const entry = String.raw`%USERPROFILE%\.local\bin`
  assert.deepEqual(editWindowsUserPath('', entry, 'add', user), { changed: true, value: entry })
  assert.deepEqual(
    editWindowsUserPath(String.raw`%SystemRoot%\bin;C:\Tools`, entry, 'add', user),
    { changed: true, value: String.raw`%SystemRoot%\bin;C:\Tools;%USERPROFILE%\.local\bin` },
  )
  assert.deepEqual(
    editWindowsUserPath(String.raw`C:\Tools;"c:/users/testuser/.local/bin/"`, entry, 'add', user),
    { changed: false, value: String.raw`C:\Tools;"c:/users/testuser/.local/bin/"` },
  )
  assert.deepEqual(
    editWindowsUserPath('%USERPROFILE%\\.local\\bin;C:\\Tools;c:\\Users\\TestUser\\.local\\bin\\', entry, 'remove', user),
    { changed: true, value: String.raw`C:\Tools` },
  )
  assert.deepEqual(
    editWindowsUserPath(String.raw`C:\Tools;%SystemRoot%\bin`, entry, 'remove', user),
    { changed: false, value: String.raw`C:\Tools;%SystemRoot%\bin` },
  )
})

test('托管入口保留参数、标准输入、退出码，不依赖 PATH', (t) => {
  const windows = process.platform === 'win32'
  const home = mkdtempSync(join(tmpdir(), 'whale-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const dir = join(home, windows ? '鲸鱼 Fish & %PATH%' : '鲸鱼 $HOME " & `pwd`')
  mkdirSync(dir)
  const entry = join(dir, 'whaleport.mjs')
  const shim = join(home, windows ? 'whaleport.cmd' : 'whaleport')
  writeFileSync(entry, `
    import { readFileSync } from 'node:fs'
    console.log(JSON.stringify({ args: process.argv.slice(2), input: readFileSync(0, 'utf8') }))
    process.exitCode = 7
  `)
  writeFileSync(shim, renderShim(process.execPath, entry), { mode: 0o755 })
  const input = '检查 "WhalePort" 输出 & %PATH% | < >\r\nsecond line '
  const args = ['参数 空格', '--flag']
  const cmdLine = windows ? '""' + shim + '" "参数 空格" --flag"' : ''
  const result = spawnSync(windows ? process.env.ComSpec : shim,
    windows ? ['/d', '/s', '/c', cmdLine] : args, {
      env: { ...process.env, PATH: '' }, windowsVerbatimArguments: windows, input, encoding: 'utf8',
    })
  assert.ifError(result.error)
  assert.equal(result.status, 7, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), { args, input })
  if (windows) {
    const chcp = '"' + join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'chcp.com') + '"'
    const cp936 = spawnSync(process.env.ComSpec, ['/d', '/s', '/c', '"' + chcp + ' 936 <nul >nul && "' + shim + '" "参数 空格" --flag"'], {
      env: { ...process.env, PATH: '' }, windowsVerbatimArguments: true, input, encoding: 'utf8',
    })
    assert.ifError(cp936.error)
    assert.equal(cp936.status, 7, cp936.stderr)
    assert.deepEqual(JSON.parse(cp936.stdout), { args, input })
    const inFile = join(home, 'stdin.txt')
    writeFileSync(inFile, input, 'utf8')
    const redir = spawnSync(
      process.env.ComSpec,
      ['/d', '/s', '/c', '"' + chcp + ' 936 <nul >nul && call "' + shim + '" "参数 空格" --flag < "' + inFile + '""'],
      { env: { ...process.env, PATH: '' }, windowsVerbatimArguments: true, encoding: 'utf8' },
    )
    assert.ifError(redir.error)
    assert.equal(redir.status, 7, redir.stderr)
    assert.deepEqual(JSON.parse(redir.stdout), { args, input })
  }
})

test('replaceFile 在 Windows 偶发 EPERM/EACCES 时重试，失败或非 Windows 时清理临时文件', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'whale-replace-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const makePair = (name) => {
    const source = join(dir, name + '.tmp')
    const target = join(dir, name + '.json')
    writeFileSync(source, 'data')
    return { source, target }
  }
  const fail = (code) => Object.assign(Error(code), { code })

  // Windows 下前两次分别抛出 EPERM 与 EACCES，第三次成功。
  {
    const { source, target } = makePair('retry-ok')
    const waits = []
    let calls = 0
    replaceFile(source, target, {
      platform: 'win32',
      wait: (ms) => waits.push(ms),
      rename: (src, dst) => {
        calls++
        if (calls === 1) throw fail('EPERM')
        if (calls === 2) throw fail('EACCES')
        renameSync(src, dst)
      },
    })
    assert.equal(calls, 3)
    assert.deepEqual(waits, [15, 30])
    assert.equal(existsSync(source), false)
    assert.equal(existsSync(target), true)
  }

  // Windows 超过重试上限后抛出最后一次错误并清理临时文件。
  {
    const { source, target } = makePair('retry-fail')
    const waits = []
    let calls = 0
    assert.throws(
      () => replaceFile(source, target, {
        platform: 'win32',
        wait: (ms) => waits.push(ms),
        rename: () => { calls++; throw fail('EPERM') },
      }),
      { code: 'EPERM' },
    )
    assert.equal(calls, 5)
    assert.deepEqual(waits, [15, 30, 45, 60])
    assert.equal(existsSync(source), false)
  }

  // 非 Windows 遇到 EPERM 不重试，直接报错并清理临时文件。
  {
    const { source, target } = makePair('posix-fail')
    const waits = []
    let calls = 0
    assert.throws(
      () => replaceFile(source, target, {
        platform: 'linux',
        wait: (ms) => waits.push(ms),
        rename: () => { calls++; throw fail('EPERM') },
      }),
      { code: 'EPERM' },
    )
    assert.equal(calls, 1)
    assert.deepEqual(waits, [])
    assert.equal(existsSync(source), false)
  }
})

test('偏好文本规范化处理 UTF-8 BOM 与 CRLF，Windows 与 POSIX 计算出相同版本号', () => {
  const win = normalizePreferences('\uFEFF第一行 "引号"\r\n第二行 & %PATH%\r第三行')
  const posix = normalizePreferences('第一行 "引号"\n第二行 & %PATH%\n第三行')
  assert.equal(win, posix)
  assert.equal(preferencesVersionOf(win), preferencesVersionOf(posix))
  assert.equal(preferencesVersionOf(normalizePreferences('\uFEFF  \r\n\t  ')), null)
})
