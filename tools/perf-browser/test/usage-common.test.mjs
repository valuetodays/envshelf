import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { withUsageRequests } from '../src/usage-common.mjs'

const origin = 'http://127.0.0.1:8080'
const check = (condition, code) => assert.ok(condition, code)
function request(page, path, method = 'GET', base = origin) {
  page.emit('request', { url: () => base + path, method: () => method })
}

test('local usage action ignores static assets and has no business requests', async () => {
  const page = new EventEmitter()
  await withUsageRequests(page, origin, 0, async () => {
    request(page, '/style.css')
    request(page, '/api/v1/folders', 'GET', 'http://example.invalid')
  }, check)
  assert.equal(page.listenerCount('request'), 0)
})

test('single value copy permits only one observed variables POST', async () => {
  const page = new EventEmitter()
  await withUsageRequests(page, origin, 1, async () => {
    request(page, '/api/v1/variables/42/reveal', 'POST')
  }, check)
  for (const events of [[], [['/api/v1/variables/42/reveal', 'GET']],
    [['/api/v1/auth/logout', 'POST']], [['/api/v1/variables/42/reveal', 'POST'], ['/api/v1/variables/42/reveal', 'POST']]]) {
    await assert.rejects(withUsageRequests(page, origin, 1, async () => {
      for (const [path, method] of events) {
        request(page, path, method)
      }
    }, check), /USAGE_REQUEST_COUNT_MISMATCH/)
    assert.equal(page.listenerCount('request'), 0)
  }
})

test('unexpected business request fails local action; observer always detaches', async () => {
  const page = new EventEmitter()
  await assert.rejects(withUsageRequests(page, origin, 0, async () => {
    request(page, '/api/v1/collections/12/variables?query=private')
  }, check), /USAGE_REQUEST_COUNT_MISMATCH/)
  assert.equal(page.listenerCount('request'), 0)
  await assert.rejects(withUsageRequests(page, origin, 0, async () => {
    throw new Error('test failure')
  }, check), /test failure/)
  assert.equal(page.listenerCount('request'), 0)
})
