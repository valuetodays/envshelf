import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { parseConfig, parseSessionConfig } from '../src/config.mjs'
import { probe } from '../src/probe.mjs'

test('standalone driver against a disposable real EnvShelf HTTP target', { timeout: 120000 }, async () => {
  const port = createServer()
  port.listen(0, '127.0.0.1')
  await once(port, 'listening')
  const address = '127.0.0.1:' + port.address().port
  port.close()
  await once(port, 'close')
  const target = 'http://' + address
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-perf-'))
  let child
  try {
    const binary = fileURLToPath(new URL('../../../bin/envshelf' + (process.platform === 'win32' ? '.exe' : ''), import.meta.url))
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('ENVSHELF_')))
    Object.assign(env, {
      ENVSHELF_DATA_DIR: dir,
      ENVSHELF_MASTER_KEY: randomBytes(32).toString('base64'),
      ENVSHELF_LISTEN_ADDR: address,
      ENVSHELF_ORIGIN: target,
      ENVSHELF_USERNAME: 'synthetic-perf',
      ENVSHELF_PASSWORD: 'Aa1' + randomBytes(18).toString('hex'),
    })
    child = spawn(binary, ['serve'], { env, stdio: 'ignore', windowsHide: true })
    let failed = false
    child.on('error', () => { failed = true })
    const deadline = Date.now() + 20000
    let ready = false
    // Health checks here only bootstrap the disposable fixture, not the driver.
    while (Date.now() < deadline && !failed && child.exitCode === null) {
      try {
        const response = await fetch(target + '/healthz', { signal: AbortSignal.timeout(1000) })
        if (response.ok && (await response.json()).status === 'ok') {
          ready = true
          break
        }
      } catch {
        // Wait for the isolated test service.
      }
      await delay(100)
    }
    assert.ok(ready, 'disposable service must be ready')
    const result = await probe(parseConfig(['--target', target, '--channel', 'chrome']))
    assert.equal(result.code, 'OK')
    assert.equal(result.status, 'PASS')
    const events = []
    const sessionConfig = parseSessionConfig(['--target', target, '--channel', 'chrome'], {
      ENVSHELF_PERF_USERNAME: env.ENVSHELF_USERNAME,
      ENVSHELF_PERF_PASSWORD: env.ENVSHELF_PASSWORD,
    })
    const session = await probe(sessionConfig, { session: true, emit: event => events.push(event) })
    assert.equal(session.code, 'OK')
    assert.equal(session.status, 'PASS')
    assert.deepEqual(events.filter(event => event.event === 'ACTION').map(event => [event.action, event.status]),
      [['login', 'PASS'], ['session_reload', 'PASS'], ['logout', 'PASS'], ['signed_out_reload', 'PASS']])
    assert.ok(!JSON.stringify(events).includes(env.ENVSHELF_PASSWORD))
    assert.ok(!JSON.stringify(events).includes(env.ENVSHELF_USERNAME))
  } finally {
    if (child && child.pid && child.exitCode === null && child.signalCode === null) {
      const ended = once(child, 'exit')
      child.kill()
      await ended
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})
