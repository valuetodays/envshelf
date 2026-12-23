import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { prometheusConfig, metricQuery, collectPrometheus } from '../src/prometheus.mjs'

const P = 'ENVSHELF_PERF_PROMETHEUS_'
const env = { [P+'URL']: 'https://monitor.example.test/prom', [P+'INSTANCE']: 'fixture:8080' }
const report = { workloadId: 'synthetic-run', startedAt: '2026-12-21T00:00:00.000Z',
  endedAt: '2026-12-21T00:01:29.000Z', phases: {
    warmup: '2026-12-21T00:00:00.000Z', active: '2026-12-21T00:00:30.000Z', cooldown: '2026-12-21T00:01:00.000Z',
  } }
const start = Date.parse(report.startedAt) / 1000
const samples = [[start, '1'], [start + 30, '1'], [start + 60, '1']]
const result = (values = samples, labels = { job: 'envshelf', instance: 'fixture:8080' }) => ({ status: 'success',
  data: { resultType: 'matrix', result: [{ metric: labels, values }] } })
const json = value => new Response(JSON.stringify(value))

test('monitoring is opt-in and rejects partial or unsafe configuration', () => {
  assert.equal(prometheusConfig({}), undefined)
  for (const bad of [{ [P+'URL']: undefined }, { [P+'INSTANCE']: '' }, { [P+'URL']: 'https://u:p@example.test' },
    { [P+'URL']: 'https://example.test?query=private' }, { [P+'STEP_SECONDS']: '0' },
    { [P+'STEP_SECONDS']: '121' }, { [P+'MAX_AGE_SECONDS']: '1' },
    { [P+'BEARER_TOKEN']: 'a\nb' }, { [P+'USERNAME']: 'user' },
    { [P+'BEARER_TOKEN']: 'secret', [P+'URL']: 'http://example.test' },
    { [P+'BEARER_TOKEN']: 'secret', [P+'USERNAME']: 'user', [P+'PASSWORD']: 'secret' }]) {
    assert.throws(() => prometheusConfig({ ...env, ...bad }), { code: 'INVALID_PROMETHEUS_CONFIG' })
  }
  const config = prometheusConfig({ ...env, [P+'BEARER_TOKEN']: 'synthetic-token' })
  assert.equal(config.endpoint, 'https://monitor.example.test/prom/api/v1/query_range')
  assert.equal(config.authorization, 'Bearer synthetic-token')
  assert.ok(!JSON.stringify(config).includes('synthetic-token'))
  const escaped = prometheusConfig({ ...env, [P+'INSTANCE']: 'x"} or up{job="y' })
  assert.ok(metricQuery(escaped, 'rss').includes(JSON.stringify(escaped.instance)))
  assert.match(metricQuery(config, 'cpu'), /rate\(process_cpu_seconds_total.*\[180s\]\)/)
  assert.match(metricQuery(config, 'rss'), /timestamp\(process_resident_memory_bytes/)
})

test('query historical range, exact labels, phase assignments and summaries without raw labels', async () => {
  const config = prometheusConfig({ ...env, [P+'BEARER_TOKEN']: 'synthetic-token' })
  const seen = []
  const observed = await collectPrometheus(config, report, { fetcher: async (url, options) => {
    assert.equal(url.origin, 'https://monitor.example.test')
    assert.equal(url.pathname, '/prom/api/v1/query_range')
    assert.equal(url.searchParams.get('start'), String(start))
    assert.equal(url.searchParams.get('end'), String(start + 89))
    assert.equal(url.searchParams.get('step'), '30')
    assert.equal(options.method, 'GET')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.Authorization, 'Bearer synthetic-token')
    seen.push(url.searchParams.get('query'))
    return json(result(samples, { job: 'envshelf', instance: 'fixture:8080', private: 'private-label' }))
  } })
  assert.equal(seen.length, 14)
  assert.equal(observed.status, 'COMPLETE')
  assert.deepEqual(observed.metrics.rss.points.map(x => x.phase), ['warmup', 'active', 'cooldown'])
  assert.deepEqual(observed.metrics.rss.summary.active, { expected: 1, samples: 1, missing: 0, min: 1, max: 1, mean: 1, last: 1 })
  assert.ok(!JSON.stringify(observed).match(/fixture:8080|synthetic-token|private-label|monitor.example/))
})

test('missing, down, invalid and ambiguous series are not zero-filled or silently aggregated', async () => {
  const config = prometheusConfig(env)
  const observed = await collectPrometheus(config, report, { fetcher: async url => {
    const q = url.searchParams.get('query')
    if (q.startsWith('(up{')) {
      return json(result([[start, '1'], [start + 30, '0']]))
    }
    if (q.includes('process_resident_memory_bytes')) {
      const data = result()
      data.data.result.push(data.data.result[0])
      return json(data)
    }
    if (q.includes('go_memstats_heap_alloc_bytes')) {
      return json(result([[start, 'NaN'], [start + 30, '2']]))
    }
    return json(result())
  } })
  assert.equal(observed.status, 'PARTIAL')
  assert.deepEqual(observed.metrics.up.points.map(x => x.value), [1, 0, null])
  assert.deepEqual(observed.metrics.db.points.map(x => x.value), [1, null, null])
  assert.equal(observed.metrics.rss.code, 'AMBIGUOUS_SERIES')
  assert.deepEqual(observed.metrics.heap.points.map(x => x.value), [null, null, null])
  assert.equal(observed.metrics.db.summary.cooldown.mean, null)
})

test('oversized body, wrong time, warning and failed request remain bounded evidence failures', async () => {
  const config = prometheusConfig(env)
  for (const reply of [
    () => new Response('x'.repeat(513 * 1024)),
    () => json(result([[start + 1, '1']])),
    () => json({ ...result(), warnings: ['private error'] }),
    () => new Response('private error', { status: 500 }),
  ]) {
    const observed = await collectPrometheus(config, report, { fetcher: async () => reply() })
    assert.equal(observed.status, 'FAILED')
    assert.ok(!JSON.stringify(observed).includes('private error'))
  }
})

test('aborted or invalid window does not query the network', async () => {
  const config = prometheusConfig(env)
  const ctrl = new AbortController()
  ctrl.abort()
  const aborted = await collectPrometheus(config, report, { signal: ctrl.signal, fetcher: () => assert.fail('network') })
  assert.equal(aborted.reason, 'CANCELLED')
  const invalid = await collectPrometheus(config, { ...report, endedAt: '2026-12-22T00:00:00.000Z' },
    { fetcher: () => assert.fail('network') })
  assert.equal(invalid.reason, 'INVALID_WINDOW')
})

test('actual HTTP query uses explicit basic credentials and never follows redirects', async () => {
  let requests = 0
  let redirected = 0
  const server = createServer((req, res) => {
    if (req.url.startsWith('/redirected')) {
      redirected += 1
    }
    requests += 1
    assert.equal(req.method, 'GET')
    assert.equal(req.headers.authorization, 'Basic ' + Buffer.from('user:synthetic').toString('base64'))
    res.writeHead(302, { Location: '/redirected' })
    res.end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const config = prometheusConfig({ ...env, [P+'URL']: 'http://127.0.0.1:' + server.address().port,
      [P+'USERNAME']: 'user', [P+'PASSWORD']: 'synthetic', [P+'ALLOW_HTTP']: 'true' })
    const observed = await collectPrometheus(config, report)
    assert.equal(observed.status, 'FAILED')
    assert.equal(requests, 14)
    assert.equal(redirected, 0)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
})

test('actual HTTP success maps numeric samples to the UTC grid', async () => {
  let requests = 0
  const server = createServer((req, res) => {
    requests += 1
    const url = new URL(req.url, 'http://localhost')
    assert.equal(url.pathname, '/api/v1/query_range')
    assert.equal(url.searchParams.get('start'), String(start))
    assert.equal(url.searchParams.get('step'), '30')
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(result()))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const config = prometheusConfig({ ...env, [P+'URL']: 'http://127.0.0.1:' + server.address().port })
    const observed = await collectPrometheus(config, report)
    assert.equal(observed.status, 'COMPLETE')
    assert.equal(requests, 14)
    assert.equal(observed.metrics.rss.summary.active.samples, 1)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
})

test('handler queries use existing histogram and report zero traffic without invented latency', async () => {
  const config = prometheusConfig(env)
  assert.match(metricQuery(config, 'requestsPerSecond'), /rate\(envshelf_http_request_duration_seconds_count/)
  assert.match(metricQuery(config, 'meanSeconds'), /rate\(envshelf_http_request_duration_seconds_sum/)
  assert.match(metricQuery(config, 'p95Seconds'), /histogram_quantile\(0.95, .*_bucket/)
  const observed = await collectPrometheus(config, report, { fetcher: async url => {
    const q = url.searchParams.get('query')
    if (q.includes('histogram_quantile') || q.includes('envshelf_http_request_duration_seconds_sum')) {
      return json(result([[start + 30, '0.004']]))
    }
    if (q.includes('envshelf_http_request_duration_seconds_count')) {
      return json(result([[start, '0'], [start + 30, '2'], [start + 60, '0']]))
    }
    return json(result())
  } })
  assert.equal(observed.status, 'COMPLETE')
  assert.equal(observed.serverTiming.status, 'COMPLETE')
  assert.deepEqual(observed.serverTiming.metrics.meanSeconds.points.map(p => p.value), [null, 0.004, null])
  assert.equal(observed.serverTiming.metrics.meanSeconds.points[0].reason, 'NO_TRAFFIC')
})
test('missing handler timing leaves resource evidence independent', async () => {
  const observed = await collectPrometheus(prometheusConfig(env), report, { fetcher: async url =>
    json(url.searchParams.get('query').includes('envshelf_http_request_duration_seconds') ?
      { status: 'success', data: { resultType: 'matrix', result: [] } } : result()) })
  assert.equal(observed.status, 'COMPLETE')
  assert.equal(observed.serverTiming.status, 'UNAVAILABLE')
})

test('120-minute stability plus observation phases uses a bounded extended monitoring window only when opted in', async () => {
  const config = prometheusConfig(env)
  const long = { ...report, profile: 'stability', endedAt: new Date((start + 7560) * 1000).toISOString(),
    phases: { warmup: report.startedAt, active: new Date((start + 60) * 1000).toISOString(),
      cooldown: new Date((start + 7260) * 1000).toISOString() } }
  let calls = 0
  const observed = await collectPrometheus(config, long, { fetcher: async url => {
    calls++
    const from = Number(url.searchParams.get('start'))
    const until = Number(url.searchParams.get('end'))
    const values = []
    for (let t = from; t <= until; t += 30) {
      values.push([t, '1'])
    }
    return json(result(values))
  } })
  assert.equal(calls, 14)
  assert.equal(observed.status, 'COMPLETE')
  assert.equal(observed.metrics.rss.summary.active.samples, 240)
  for (const invalid of [{ ...long, profile: undefined },
    { ...long, endedAt: new Date((start + 9001) * 1000).toISOString() }]) {
    assert.equal((await collectPrometheus(config, invalid, { fetcher: () => assert.fail('network') })).reason, 'INVALID_WINDOW')
  }
})
