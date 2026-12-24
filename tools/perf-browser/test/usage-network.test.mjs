import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { NETWORK_LIMIT, USAGE_NETWORK_LIMIT, observeUsageNetwork } from '../src/network.mjs'
import { summarizeUsageNetwork } from '../src/usage-network.mjs'

const origin = 'https://fixture.example'
function fixture() {
  const context = new EventEmitter()
  let time = 0
  const options = { now: () => time, utc: () => new Date(time).toISOString() }
  const observer = observeUsageNetwork(context, origin, options)
  function start(path, method = 'GET', errorText = 'private-error') {
    const req = { url: () => path.startsWith('/') ? origin + path : path, method: () => method,
      failure: () => ({ errorText }) }
    context.emit('request', req)
    return req
  }
  function finish(request, status = 200, elapsed = 10) {
    time += elapsed
    context.emit('response', { request: () => request, status: () => status })
    context.emit('requestfinished', request)
  }
  return { context, observer, start, finish }
}

test('only requests starting within the measurement window enter the bounded report', () => {
  const { context, observer, start, finish } = fixture()
  finish(start('/api/v1/auth/login', 'POST'))
  finish(start('/api/v1/folders', 'POST'))
  observer.start()
  finish(start('/api/v1/collections/123456/export?secret=private', 'GET'), 200, 15)
  finish(start('/api/v1/collections/123456/variables', 'GET'), 200, 25)
  finish(start('/assets/app.js'))
  finish(start('https://foreign.example/api/v1/variables'))
  const evidence = observer.finish()
  finish(start('/api/v1/auth/logout', 'POST'))
  assert.equal(observer.finish(), evidence)
  assert.throws(observer.start, /INVALID_NETWORK_WINDOW/)
  for (const event of ['request', 'response', 'requestfinished', 'requestfailed']) {
    assert.equal(context.listenerCount(event), 0)
  }
  const report = summarizeUsageNetwork(evidence)
  assert.equal(report.status, 'COMPLETE')
  assert.equal(report.observedStarts, 2)
  assert.equal(report.summary.latencyMs.p95, 25)
  assert.deepEqual(Object.keys(report.byOperation), ['GET export', 'GET variables'])
  assert.equal(report.byOperation['GET export'].total, 1)
  assert.ok(report.records.every(row => row.startedAt >= report.windowStartedAt && row.endedAt <= report.windowEndedAt))
  assert.doesNotMatch(JSON.stringify(report), /123456|private|fixture\.example|foreign\.example|\/api\//)
})

test('cross-boundary and unfinished requests cannot be treated as complete evidence', () => {
  const { observer, start, finish } = fixture()
  const crossing = start('/api/v1/folders')
  observer.start()
  finish(crossing)
  finish(start('/api/v1/folders'))
  const pending = start('/api/v1/variables/987')
  const report = summarizeUsageNetwork(observer.finish())
  finish(pending)
  assert.equal(report.status, 'PARTIAL')
  assert.equal(report.overlap, 1)
  assert.equal(report.unfinished, 1)
  assert.equal(report.observedStarts, 2)
  assert.equal(report.records.length, 1)
})

test('finite caps account for dropped requests before and within measurement', () => {
  const { observer, start, finish } = fixture()
  for (let i = 0; i <= NETWORK_LIMIT; i += 1) {
    start('/api/v1/folders')
  }
  observer.start()
  for (let i = 0; i <= USAGE_NETWORK_LIMIT; i += 1) {
    finish(start('/api/v1/folders'))
  }
  const report = summarizeUsageNetwork(observer.finish())
  assert.equal(report.status, 'PARTIAL')
  assert.equal(report.limit, USAGE_NETWORK_LIMIT)
  assert.equal(report.records.length, USAGE_NETWORK_LIMIT)
  assert.equal(report.overlap, NETWORK_LIMIT)
  assert.equal(report.preWindowDropped, 1)
  assert.equal(report.dropped, 1)
  assert.equal(report.observedStarts, USAGE_NETWORK_LIMIT + 1)
})

test('known HTTP and transport failures remain separate from evidence completeness', () => {
  const { context, observer, start, finish } = fixture()
  observer.start()
  finish(start('/api/v1/folders'), 503)
  const aborted = start('/api/v1/variables/99', 'GET', 'net::ERR_ABORTED')
  context.emit('requestfailed', aborted)
  const report = summarizeUsageNetwork(observer.finish())
  assert.equal(report.status, 'COMPLETE')
  assert.equal(report.summary.failed, 2)
  assert.equal(report.summary.outcomes['5xx'], 1)
  assert.equal(report.summary.failureKinds.aborted, 1)
  assert.equal(report.summary.latencyMs.samples, 0)
})

test('no window or unknown response cannot yield complete evidence', () => {
  const notStarted = fixture()
  assert.equal(summarizeUsageNetwork(notStarted.observer.finish()).status, 'UNAVAILABLE')
  const { context, observer, start } = fixture()
  observer.start()
  context.emit('requestfinished', start('/api/v1/folders'))
  const report = summarizeUsageNetwork(observer.finish())
  assert.equal(report.status, 'PARTIAL')
  assert.equal(report.summary.outcomes.unknown, 1)
})


test('UTC clock discontinuity does not produce a complete measurement window', () => {
  const { observer, start, finish } = fixture()
  observer.start()
  finish(start('/api/v1/folders'))
  const evidence = observer.finish()
  assert.equal(summarizeUsageNetwork({ ...evidence, windowEndedAt: '1969-12-31T23:59:59.000Z' }).status, 'PARTIAL')
})
