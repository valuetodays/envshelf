import { ProbeError } from './config.mjs'

const PREFIX = 'ENVSHELF_PERF_PROMETHEUS_'
const MAX_BODY = 512 * 1024
const MAX_SECONDS = 7200
// Two hours of admission plus warmup, drain and cooldown; still bounded.
const MAX_STABILITY_SECONDS = 9000
const METRICS = Object.freeze({
  up: ['up', 'boolean'],
  uptime: ['envshelf_uptime_seconds', 'seconds'],
  rss: ['process_resident_memory_bytes', 'bytes'],
  heap: ['go_memstats_heap_alloc_bytes', 'bytes'],
  goroutines: ['go_goroutines', 'count'],
  cpu: ['process_cpu_seconds_total', 'percent_one_core'],
  db: ['envshelf_db_size_bytes', 'bytes'],
  wal: ['envshelf_db_wal_size_bytes', 'bytes'],
  inFlight: ['envshelf_http_requests_in_flight', 'count'],
  gcCount: ['go_gc_duration_seconds_count', 'count'],
  gcPause: ['go_gc_duration_seconds_sum', 'seconds'],
})
const HANDLER_METRICS = Object.freeze({
  requestsPerSecond: 'requests_per_second',
  meanSeconds: 'seconds',
  p95Seconds: 'seconds',
})
const PHASES = ['warmup', 'active', 'cooldown']

export function prometheusConfig(env) {
  const get = name => env[PREFIX + name]
  if (!Object.keys(env).some(key => key.startsWith(PREFIX))) {
    return undefined
  }
  const raw = get('URL')
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new ProbeError('INVALID_PROMETHEUS_CONFIG')
  }
  const valid = value => typeof value === 'string' && value.length > 0 && value.length <= 256 &&
    !/[\u0000-\u001f\u007f]/u.test(value)
  const instance = get('INSTANCE')
  const job = get('JOB') ?? 'envshelf'
  const bearer = get('BEARER_TOKEN')
  const username = get('USERNAME')
  const password = get('PASSWORD')
  const basic = username !== undefined || password !== undefined
  const step = Number(get('STEP_SECONDS') ?? '30')
  const maxAge = Number(get('MAX_AGE_SECONDS') ?? String(Math.max(90, step * 2)))
  if (!valid(raw) || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || raw.includes('@') || !valid(instance) || !valid(job) ||
      !Number.isInteger(step) || step < 15 || step > 120 ||
      !Number.isInteger(maxAge) || maxAge < step || maxAge > 300 ||
      (bearer !== undefined && (!valid(bearer) || /\s/u.test(bearer) || basic)) ||
      (basic && (!valid(username) || username.includes(':') || !valid(password))) ||
      (url.protocol === 'http:' && (bearer !== undefined || basic) && get('ALLOW_HTTP') !== 'true')) {
    throw new ProbeError('INVALID_PROMETHEUS_CONFIG')
  }
  const endpoint = new URL(url.toString())
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '') + '/api/v1/query_range'
  const authorization = bearer !== undefined ? 'Bearer ' + bearer : basic ?
    'Basic ' + Buffer.from(username + ':' + password).toString('base64') : undefined
  return Object.freeze(Object.defineProperties({ step, maxAge }, {
    endpoint: { value: endpoint.href }, instance: { value: instance }, job: { value: job },
    authorization: { value: authorization },
  }))
}

// Exact labels, never caller-supplied expressions or regex matchers.
export function metricQuery(config, key) {
  const selector = '{job=' + JSON.stringify(config.job) + ',instance=' + JSON.stringify(config.instance) + '}'
  const up = 'up' + selector
  const fresh = series => '(' + series + ' and (time() - timestamp(' + series + ') <= ' + config.maxAge + '))'
  if (Object.hasOwn(HANDLER_METRICS, key)) {
    const histogram = 'envshelf_http_request_duration_seconds'
    const window = Math.max(120, config.maxAge * 2)
    const rate = suffix => {
      const series = histogram + suffix + selector
      return '(rate(' + series + '[' + window + 's]) and ' + fresh(series) + ')'
    }
    const count = rate('_count')
    const positive = '(' + count + ' > 0)'
    const value = key === 'requestsPerSecond' ? count : key === 'meanSeconds' ?
      '(' + rate('_sum') + ' / ' + positive + ')' :
      '(histogram_quantile(0.95, ' + rate('_bucket') + ') and ' + positive + ')'
    return '(' + value + ') and on(job,instance) (' + fresh(up) + ' == 1)'
  }
  const metric = METRICS[key][0] + selector
  if (key === 'up') {
    return fresh(up)
  }
  const value = key === 'cpu' ? '(100 * rate(' + metric + '[' + Math.max(120, config.maxAge * 2) + 's])) and ' + fresh(metric) : fresh(metric)
  return '(' + value + ') and on(job,instance) (' + fresh(up) + ' == 1)'
}

function timeline(report, step) {
  const times = [...PHASES.map(phase => Date.parse(report.phases?.[phase])), Date.parse(report.endedAt)]
  if (!times.every(Number.isFinite) || times.some((v, i) => i > 0 && v < times[i - 1]) ||
      times[3] - times[0] > (report.profile === 'stability' ? MAX_STABILITY_SECONDS : MAX_SECONDS) * 1000) {
    return null
  }
  const start = Math.ceil(times[0] / 1000)
  const end = Math.floor(times[3] / 1000)
  const points = []
  for (let t = start; t <= end; t += step) {
    const phase = t * 1000 < times[1] ? 'warmup' : t * 1000 < times[2] ? 'active' : 'cooldown'
    points.push({ t, phase })
  }
  return { start, end, points }
}

async function boundedJSON(response) {
  if (!response.ok || !response.body) {
    throw new Error('HTTP')
  }
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      size += value.byteLength
      if (size > MAX_BODY) {
        throw new Error('BODY_LIMIT')
      }
      chunks.push(Buffer.from(value))
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } finally {
    await reader.cancel().catch(() => {})
  }
}

async function range(config, key, grid, signal, fetcher) {
  const url = new URL(config.endpoint)
  url.search = new URLSearchParams({ query: metricQuery(config, key),
    start: String(grid.start), end: String(grid.end), step: String(config.step), timeout: '8s' }).toString()
  try {
    const timeout = AbortSignal.timeout(10000)
    const response = await fetcher(url, { method: 'GET', redirect: 'error',
      headers: config.authorization ? { Authorization: config.authorization } : {},
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
    const data = await boundedJSON(response)
    if (data.status !== 'success' || data.data?.resultType !== 'matrix' || !Array.isArray(data.data.result) ||
        data.warnings?.length || data.infos?.length) {
      return { code: 'INVALID_RESPONSE', values: new Map() }
    }
    const series = data.data.result
    if (series.length === 0) {
      return { code: 'NO_DATA', values: new Map() }
    }
    if (series.length !== 1 || series[0].metric?.job !== config.job ||
        series[0].metric?.instance !== config.instance || !Array.isArray(series[0].values)) {
      return { code: 'AMBIGUOUS_SERIES', values: new Map() }
    }
    const allowed = new Set(grid.points.map(point => point.t))
    const values = new Map()
    for (const tuple of series[0].values) {
      if (!Array.isArray(tuple) || tuple.length !== 2 || !allowed.has(tuple[0]) ||
          values.has(tuple[0]) || typeof tuple[1] !== 'string' || !tuple[1].trim()) {
        return { code: 'INVALID_RESPONSE', values: new Map() }
      }
      const numeric = Number(tuple[1])
      values.set(tuple[0], Number.isFinite(numeric) && numeric >= 0 &&
        (key !== 'up' || numeric === 0 || numeric === 1) ? numeric : null)
    }
    return { code: 'OK', values }
  } catch {
    return { code: signal?.aborted ? 'CANCELLED' : 'QUERY_FAILED', values: new Map() }
  }
}

function summarize(points, phase) {
  const rows = points.filter(point => point.phase === phase)
  const values = rows.map(point => point.value).filter(value => value !== null)
  return { expected: rows.length, samples: values.length, missing: rows.length - values.length,
    min: values.length ? Math.min(...values) : null, max: values.length ? Math.max(...values) : null,
    mean: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
    last: rows.at(-1)?.value ?? null }
}

export async function collectPrometheus(config, report, { signal, fetcher = fetch } = {}) {
  const base = { schemaVersion: 1, workloadId: report.workloadId, startedAt: report.startedAt,
    endedAt: report.endedAt, phases: report.phases, stepSeconds: config.step, maxAgeSeconds: config.maxAge,
    cpuRateWindowSeconds: Math.max(120, config.maxAge * 2) }
  const grid = timeline(report, config.step)
  if (!grid || grid.points.length === 0 || signal?.aborted) {
    return { ...base, status: 'FAILED', reason: signal?.aborted ? 'CANCELLED' : 'INVALID_WINDOW', metrics: {} }
  }
  const metrics = {}
  let up
  for (const [key, [, unit]] of Object.entries(METRICS)) {
    const result = signal?.aborted ? { code: 'CANCELLED', values: new Map() } :
      await range(config, key, grid, signal, fetcher)
    if (key === 'up') {
      up = result.values
    }
    const points = grid.points.map(({ t, phase }) => ({ at: new Date(t * 1000).toISOString(), phase,
      value: key === 'up' || up.get(t) === 1 ? result.values.get(t) ?? null : null }))
    metrics[key] = { unit, code: result.code, points,
      summary: Object.fromEntries(PHASES.map(phase => [phase, summarize(points, phase)])) }
  }
  // Independent timing evidence: zero traffic has no defined latency.
  const handlerMetrics = {}
  for (const [key, unit] of Object.entries(HANDLER_METRICS)) {
    const result = signal?.aborted ? { code: 'CANCELLED', values: new Map() } :
      await range(config, key, grid, signal, fetcher)
    const points = grid.points.map(({ t, phase }, index) => {
      const count = handlerMetrics.requestsPerSecond?.points[index].value
      const noTraffic = key !== 'requestsPerSecond' && count === 0 && up.get(t) === 1
      const value = up.get(t) === 1 && (key === 'requestsPerSecond' || count > 0) ? result.values.get(t) ?? null : null
      return { at: new Date(t * 1000).toISOString(), phase, value,
        ...(noTraffic ? { reason: 'NO_TRAFFIC' } : {}) }
    })
    handlerMetrics[key] = { unit, code: result.code, points,
      summary: Object.fromEntries(PHASES.map(phase => [phase, summarize(points, phase)])) }
  }
  const timingComplete = Object.values(handlerMetrics).every(metric =>
    ['OK', 'NO_DATA'].includes(metric.code) &&
    metric.points.every(point => point.value !== null || point.reason === 'NO_TRAFFIC'))
  const timingAny = Object.values(handlerMetrics).some(metric => metric.points.some(point => point.value !== null))
  const serverTiming = { status: timingComplete ? 'COMPLETE' : timingAny ? 'PARTIAL' : 'UNAVAILABLE',
    rateWindowSeconds: Math.max(120, config.maxAge * 2), metrics: handlerMetrics }
  const all = Object.values(metrics)
  const complete = all.every(metric => metric.code === 'OK' &&
    metric.points.every(point => point.value !== null) &&
    PHASES.every(phase => metric.summary[phase].samples > 0))
  const any = all.some(metric => metric.points.some(point => point.value !== null))
  return { ...base, status: complete ? 'COMPLETE' : any ? 'PARTIAL' : 'FAILED',
    reason: signal?.aborted ? 'CANCELLED' : complete ? 'OK' : 'MISSING_OR_INVALID_SAMPLES', metrics, serverTiming }
}
