import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { NETWORK_LIMIT, USAGE_NETWORK_LIMIT, observeUsageNetwork, observeNetwork } from '../src/network.mjs'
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


test('traffic classes capture the request-start scope even when completion occurs later', async () => {
  const { observer, start, finish } = fixture()
  observer.start()
  let earlier
  await observer.withTask({ worker: 1, index: 12, private: 'do-not-store' }, async () => {
    earlier = start('/api/v1/folders')
    await observer.withAuxiliary('verification', async () => {
      finish(start('/api/v1/variables/1/reveal', 'POST'))
    })
    await observer.withAuxiliary('fixture_maintenance', async () => {
      finish(start('/api/v1/collections/1/variables/bulk-delete', 'POST'))
    })
    finish(start('/api/v1/collections/1/export'))
  })
  await observer.withTask({ worker: 2, index: 13 }, async () => {
    finish(earlier)
    finish(start('/api/v1/folders'))
  })
  finish(start('/api/v1/collections'))
  const report = summarizeUsageNetwork(observer.finish())
  assert.equal(report.status, 'COMPLETE')
  assert.deepEqual(report.records.map(row => [row.trafficClass, row.worker, row.logicalIndex]), [
    ['verification', 1, 12], ['fixture_maintenance', 1, 12], ['business_task', 1, 12],
    ['business_task', 1, 12], ['business_task', 2, 13], ['unattributed', undefined, undefined],
  ])
  assert.deepEqual(Object.values(report.byTrafficClass).map(stats => stats.total), [3, 1, 1, 1])
  assert.equal(report.byTrafficClass.verification.byOperation['POST variables'].total, 1)
  assert.equal(report.byTrafficClass.fixture_maintenance.byOperation['POST variables'].total, 1)
  assert.equal(report.observedStarts, 6)
  assert.equal(report.summary.total, 6)
  assert.doesNotMatch(JSON.stringify(report), /do-not-store|private|fixture\.example|\/api\//)
})

test('scope admission is bounded, rejects overlap, and resets after errors', async () => {
  const { observer, start, finish } = fixture()
  const work = async () => {}
  const identity = { worker: 1, index: 1 }
  await assert.rejects(observer.withTask(identity, work), /INVALID_USAGE_TRAFFIC_SCOPE/)
  observer.start()
  await assert.rejects(observer.withAuxiliary('verification', work), /INVALID_USAGE_TRAFFIC_SCOPE/)
  for (const task of [null, { worker: 0, index: 1 }, { worker: 6, index: 1 }, { worker: 1, index: 0 },
    { worker: 1, index: 301 }, { worker: 1, index: 1.5 }]) {
    await assert.rejects(observer.withTask(task, work), /INVALID_USAGE_TRAFFIC_SCOPE/)
  }
  await assert.rejects(observer.withTask(identity, async () => {
    await assert.rejects(observer.withTask(identity, work), /INVALID_USAGE_TRAFFIC_SCOPE/)
    await assert.rejects(observer.withAuxiliary('business_task', work), /INVALID_USAGE_TRAFFIC_SCOPE/)
    await assert.rejects(observer.withAuxiliary('verification', async () => {
      await assert.rejects(observer.withAuxiliary('fixture_maintenance', work), /INVALID_USAGE_TRAFFIC_SCOPE/)
      finish(start('/api/v1/variables/1/reveal', 'POST'))
      throw new Error('synthetic failure')
    }), /synthetic failure/)
    finish(start('/api/v1/folders'))
    throw new Error('task failure')
  }), /task failure/)
  finish(start('/api/v1/folders'))
  const report = summarizeUsageNetwork(observer.finish())
  assert.deepEqual(report.records.map(row => row.trafficClass), ['verification', 'business_task', 'unattributed'])
  assert.equal(report.scopeActiveAtClose, false)
  await assert.rejects(observer.withTask(identity, work), /INVALID_USAGE_TRAFFIC_SCOPE/)
})

test('closing an active scope or corrupted attribution cannot produce complete evidence', async () => {
  const { observer, start, finish } = fixture()
  observer.start()
  await observer.withTask({ worker: 1, index: 1 }, async () => {
    finish(start('/api/v1/folders'))
    const evidence = observer.finish()
    assert.equal(evidence.scopeActiveAtClose, true)
    assert.equal(summarizeUsageNetwork(evidence).status, 'PARTIAL')
  })
  assert.equal(observer.finish().scopeActiveAtClose, true)
  const ordinary = fixture()
  ordinary.observer.start()
  ordinary.finish(ordinary.start('/api/v1/folders'))
  const evidence = ordinary.observer.finish()
  for (const invalid of [{ trafficClass: 'unknown' }, { trafficClass: 'business_task' },
    { trafficClass: 'unattributed', worker: 1, logicalIndex: 1 }]) {
    assert.equal(summarizeUsageNetwork({ ...evidence, records: [{ ...evidence.records[0], ...invalid }] }).status, 'PARTIAL')
  }
})

test('lifetime observer retains its previous record schema', () => {
  const context = new EventEmitter()
  const finish = observeNetwork(context, origin)
  const req = { url: () => origin + '/api/v1/folders', method: () => 'GET' }
  context.emit('request', req)
  context.emit('response', { request: () => req, status: () => 200 })
  context.emit('requestfinished', req)
  const evidence = finish()
  assert.equal(evidence.records.length, 1)
  assert.deepEqual(Object.keys(evidence.records[0]).sort(),
    ['elapsedMs', 'endedAt', 'group', 'method', 'outcome', 'startedAt', 'statusCode'].sort())
})
