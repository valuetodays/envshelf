import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseConfig } from '../src/config.mjs'
import { allowedRequest, probe } from '../src/probe.mjs'

const config = parseConfig(['--target', 'https://test.example.com'])
test('request policy allows same-origin reads but not mutating/cross-origin requests', () => {
  for (const method of ['GET', 'HEAD', 'OPTIONS']) {
    assert.equal(allowedRequest('https://test.example.com/api/v1/auth/me', method, config.origin), true)
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal(allowedRequest(config.target, method, config.origin), false)
  }
  for (const url of ['https://other.example.com', 'http://test.example.com', 'https://test.example.com:8443', 'bad']) {
    assert.equal(allowedRequest(url, 'GET', config.origin), false)
  }
})

test('launch failure returns bounded evidence without raw error text', async () => {
  const events = []
  const result = await probe(config, {
    launch: async () => { throw new Error('private synthetic error') },
    emit: event => events.push(event),
  })
  assert.equal(result.code, 'BROWSER_LAUNCH_FAILED')
  assert.equal(result.status, 'FAIL')
  assert.equal(events[0].event, 'START')
  assert.equal(events[1].event, 'END')
  assert.equal(events[0].runId, events[1].runId)
  assert.ok(result.elapsedMs >= 0)
  assert.ok(Date.parse(result.endedAt) >= Date.parse(result.startedAt))
  assert.ok(!JSON.stringify(events).includes('private synthetic error'))
})

test('context initialization and cleanup errors still close browser', async () => {
  const closed = []
  const result = await probe(config, {
    launch: async () => ({
      newContext: async () => ({
        route: async () => { throw new Error('synthetic failure') },
        close: async () => { closed.push('context'); throw new Error('synthetic close failure') },
      }),
      close: async () => { closed.push('browser') },
    }),
  })
  assert.equal(result.code, 'CLEANUP_FAILED')
  assert.deepEqual(closed, ['context', 'browser'])
})

test('authentication permits only the current exact same-origin POST action', async () => {
  const { sessionRequest } = await import('../src/session.mjs')
  const url = config.origin + '/api/v1/auth/login'
  assert.ok(sessionRequest(url, 'POST', config.origin, 'login'))
  assert.ok(!sessionRequest(url, 'POST', config.origin, null))
  assert.ok(!sessionRequest(url, 'POST', config.origin, 'logout'))
  assert.ok(!sessionRequest(url + '?x=1', 'POST', config.origin, 'login'))
  assert.ok(!sessionRequest(url, 'GET', config.origin, 'login'))
  assert.ok(!sessionRequest('https://other.example.com/api/v1/auth/login', 'POST', config.origin, 'login'))
  assert.ok(!sessionRequest(config.origin + '/api/v1/users', 'POST', config.origin, 'login'))
})
