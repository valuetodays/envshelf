import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseConfig, parseSessionConfig, pinSessionConfig } from '../src/config.mjs'

test('explicit root target, headless default and bounded configurable timeout', () => {
  assert.deepEqual(parseConfig(['--target', 'http://127.0.0.1:8080']), {
    target: 'http://127.0.0.1:8080/', origin: 'http://127.0.0.1:8080',
    channel: undefined, headless: true, timeoutMs: 15000,
  })
  assert.deepEqual(parseConfig(['--target', 'https://test.example.com/', '--headed', '--channel', 'chrome', '--timeout-ms', '1000'],
    { ENVSHELF_PERF_TARGET: 'https://ignored.example.com' }), {
    target: 'https://test.example.com/', origin: 'https://test.example.com',
    channel: 'chrome', headless: false, timeoutMs: 1000,
  })
  assert.equal(parseConfig([], { ENVSHELF_PERF_TARGET: 'https://test.example.com' }).timeoutMs, 15000)
  assert.equal(parseConfig(['--target', 'http://[::1]:8080/']).origin, 'http://[::1]:8080')
})

test('reject absent, malformed, credentialed or non-root targets before launch', () => {
  assert.throws(() => parseConfig([]), { code: 'TARGET_REQUIRED' })
  for (const target of ['ftp://test.example.com', 'file:///tmp/x', 'https://user:secret@test.example.com', 'https://@test.example.com',
    'https://test.example.com/path', 'https://test.example.com/?secret=1', 'https://test.example.com/#fragment',
    'https://test.example.com?', 'https://test.example.com#', 'https://test.example.com/../',
    'http://test.example.com\\x', ' http://test.example.com', 'https://test.example.com:65536']) {
    assert.throws(() => parseConfig(['--target', target]), { code: 'INVALID_TARGET' })
  }
})

test('reject unknown, repeated and malformed options', () => {
  const base = ['--target', 'https://test.example.com']
  for (const args of [['--unknown'], ['--headed', '--headed'], ['--target', 'https://other.example.com']]) {
    assert.throws(() => parseConfig([...base, ...args]), { code: 'INVALID_ARGUMENT' })
  }
  assert.throws(() => parseConfig(['--target']), { code: 'MISSING_ARGUMENT' })
  assert.throws(() => parseConfig([...base, '--channel', 'other']), { code: 'INVALID_CHANNEL' })
  for (const value of ['999', '60001', '1e4', '1000.5']) {
    assert.throws(() => parseConfig([...base, '--timeout-ms', value]), { code: 'INVALID_TIMEOUT' })
  }
})

test('session config requires credentials, preserves whitespace and hides them from serialization', () => {
  const args = ['--target', 'https://test.example.com']
  const env = { ENVSHELF_PERF_USERNAME: 'synthetic-user', ENVSHELF_PERF_PASSWORD: ' Aa1 synthetic password ' }
  assert.throws(() => parseSessionConfig(args), { code: 'USERNAME_REQUIRED_OR_INVALID' })
  assert.throws(() => parseSessionConfig(args, { ...env, ENVSHELF_PERF_PASSWORD: '' }), { code: 'PASSWORD_REQUIRED_OR_INVALID' })
  assert.throws(() => parseSessionConfig(args, { ...env, ENVSHELF_PERF_PASSWORD: 'Aa1' + 'é'.repeat(40) }), { code: 'PASSWORD_REQUIRED_OR_INVALID' })
  assert.throws(() => parseSessionConfig([...args, '--password', 'synthetic'], env), { code: 'INVALID_ARGUMENT' })
  const config = parseSessionConfig(args, env)
  assert.ok(config.username === env.ENVSHELF_PERF_USERNAME)
  assert.ok(config.password === env.ENVSHELF_PERF_PASSWORD)
  assert.ok(!JSON.stringify(config).includes(env.ENVSHELF_PERF_PASSWORD))
  assert.ok(!JSON.stringify(config).includes(env.ENVSHELF_PERF_USERNAME))
  assert.throws(() => parseSessionConfig(['--target', 'http://192.0.2.10:8080'], env), { code: 'HTTP_CREDENTIALS_REQUIRE_OPT_IN' })
  assert.equal(parseSessionConfig(['--target', 'http://192.0.2.10:8080'], { ...env, ENVSHELF_PERF_ALLOW_HTTP: 'true' }).origin, 'http://192.0.2.10:8080')
  assert.equal(parseSessionConfig(['--target', 'http://127.0.0.1:8080'], env).origin, 'http://127.0.0.1:8080')
})

test('session snapshot retains real parsed credentials without enumeration and isolates mutable callers', () => {
  const env = { ENVSHELF_PERF_USERNAME: 'synthetic-user', ENVSHELF_PERF_PASSWORD: ' Aa1 synthetic password ' }
  const parsed = parseSessionConfig(['--target', 'http://127.0.0.1:8080', '--channel', 'chrome'], env)
  const mutable = { ...parsed, username: parsed.username, password: parsed.password, extra: 'not-pinned' }
  for (const source of [parsed, mutable]) {
    const pinned = pinSessionConfig(source)
    assert.notEqual(pinned, source)
    assert.deepEqual(pinned, parsed)
    assert.equal(pinned.username, env.ENVSHELF_PERF_USERNAME)
    assert.equal(pinned.password, env.ENVSHELF_PERF_PASSWORD)
    assert.ok(Object.isFrozen(pinned))
    assert.deepEqual(Object.keys(pinned), Object.keys(parsed))
    assert.equal(JSON.stringify(pinned), JSON.stringify(parsed))
    for (const key of ['username', 'password']) {
      assert.equal(Object.getOwnPropertyDescriptor(pinned, key).enumerable, false)
      assert.equal(Object.getOwnPropertyDescriptor(pinned, key).writable, false)
    }
    if (source === mutable) {
      source.username = 'changed-user'
      source.password = 'changed-password'
      source.origin = 'https://invalid.example'
      assert.equal(pinned.username, env.ENVSHELF_PERF_USERNAME)
      assert.equal(pinned.password, env.ENVSHELF_PERF_PASSWORD)
      assert.equal(pinned.origin, parsed.origin)
    }
  }
})
