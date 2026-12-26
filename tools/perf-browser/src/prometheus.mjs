import { ProbeError } from './config.mjs'
import { buildUsageCohortReport } from './usage-cohort-report.mjs'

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
export function metricQuery(config, key, { notBefore } = {}) {
  const selector = '{job=' + JSON.stringify(config.job) + ',instance=' + JSON.stringify(config.instance) + '}'
  const up = 'up' + selector
  const fresh = series => '(' + series + ' and (time() - timestamp(' + series + ') <= ' + config.maxAge + ')' +
    (notBefore === undefined ? '' : ' and (timestamp(' + series + ') >= ' + notBefore + ')') + ')'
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
  const metric = (key === 'cpuSeconds' ? 'process_cpu_seconds_total' : METRICS[key][0]) + selector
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

async function range(config, key, grid, signal, fetcher, queryOptions) {
  const url = new URL(config.endpoint)
  url.search = new URLSearchParams({ query: metricQuery(config, key, queryOptions),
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

// Usage reports use the actual closed HTTP window, not legacy cycle phases.
// A query evaluation at the exclusive end can already contain cleanup traffic.
const USAGE_PHASES = ['prepare', 'warmup', 'measure', 'cooldown', 'cleanup']
const MAX_USAGE_SECONDS = 1800
const validUtc = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
  new Date(Date.parse(value)).toISOString() === value
const validRunId = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)

function usageWindow(evidence) {
  if (!evidence || typeof evidence !== 'object') {
    return null
  }
  const { schedule, network, end } = evidence
  if (!validRunId(end?.runId) || end.event !== 'END' || end.status !== 'PASS' || end.code !== 'OK' ||
      schedule?.event !== 'USAGE_SCHEDULE' || schedule.kind !== 'usage-schedule' || schedule.runId !== end.runId ||
      schedule.status !== 'PASS' || schedule.reason !== 'PLAN_COMPLETE' || schedule.recoveryRequired !== false ||
      network?.event !== 'USAGE_NETWORK' || network.kind !== 'usage-network' || network.runId !== end.runId ||
      network.status !== 'COMPLETE' || network.dropped !== 0 || network.unfinished !== 0 ||
      network.overlap !== 0 || network.preWindowDropped !== 0 ||
      !Number.isInteger(schedule.plannedActions) || schedule.plannedActions < 100 || schedule.plannedActions > 1500 ||
      schedule.summary?.total !== schedule.plannedActions || schedule.summary.passed !== schedule.plannedActions ||
      schedule.summary.failed !== 0 ||
      !Number.isSafeInteger(network.observedStarts) || network.observedStarts <= 0 ||
      network.summary?.total !== network.observedStarts || network.summary.passed !== network.observedStarts ||
      network.summary.failed !== 0 || !Array.isArray(schedule.phases) || schedule.phases.length !== USAGE_PHASES.length ||
      ![end.startedAt, end.endedAt, network.windowStartedAt, network.windowEndedAt].every(validUtc)) {
    return null
  }
  const phases = schedule.phases
  if (!phases.every((phase, index) => phase?.name === USAGE_PHASES[index] &&
      validUtc(phase.startedAt) && validUtc(phase.endedAt) && phase.startedAt <= phase.endedAt &&
      (index === 0 || phases[index - 1].endedAt <= phase.startedAt))) {
    return null
  }
  const measure = phases[2]
  const from = network.windowStartedAt
  const until = network.windowEndedAt
  if (end.startedAt > phases[0].startedAt || end.endedAt < phases.at(-1).endedAt ||
      from < measure.startedAt || until > measure.endedAt || from >= until ||
      Date.parse(until) - Date.parse(from) > MAX_USAGE_SECONDS * 1000) {
    return null
  }
  return { runId: end.runId, startedAt: from, endedAt: until,
    logicalActions: schedule.plannedActions, httpRequests: network.observedStarts }
}

function usageGrid(window, step) {
  const start = Math.ceil(Date.parse(window.startedAt) / 1000)
  const end = Math.ceil(Date.parse(window.endedAt) / 1000) - 1
  const points = []
  for (let t = start; t <= end; t += step) {
    points.push({ t, phase: 'measure' })
  }
  return { start, end, points }
}

// Only consecutive, complete, non-reset observed samples support deltas.
// These are evaluation-time observations, not exact boundary counter values.
function observedChange(metric, uptime, counter) {
  if (metric.points.length < 2 || metric.points.some(point => point.value === null) ||
      uptime.points.some((point, index) => point.value === null ||
        (index > 0 && point.value <= uptime.points[index - 1].value)) ||
      (counter && metric.points.some((point, index) => index > 0 && point.value < metric.points[index - 1].value))) {
    return { status: 'UNAVAILABLE' }
  }
  const first = metric.points[0]
  const last = metric.points.at(-1)
  return { status: 'OBSERVED', from: first.at, until: last.at, samples: metric.points.length,
    first: first.value, last: last.value, delta: last.value - first.value }
}

// Internal read-only collector. No automatic call from a browser session or
// new remote execution entry. Caller explicitly supplies monitoring config.
export async function collectUsagePrometheus(config, evidence, { signal, fetcher = fetch } = {}) {
  return collectUsageWindow(config, usageWindow(evidence), { signal, fetcher })
}

export async function collectUsageCohortPrometheus(config, result, events, size, options = {}) {
  const report = buildUsageCohortReport(result, events, size, options.fixtureProfile)
  return collectUsageWindow(config, report.window, options)
}

async function collectUsageWindow(config, window, { signal, fetcher = fetch } = {}) {
  const base = { schemaVersion: 1, kind: 'usage-prometheus', window }
  const validConfig = config && Number.isInteger(config.step) && config.step >= 15 && config.step <= 120 &&
    Number.isInteger(config.maxAge) && config.maxAge >= config.step && config.maxAge <= 300
  if (!window || !validConfig || signal?.aborted) {
    return { ...base, status: 'UNAVAILABLE', reason: signal?.aborted ? 'CANCELLED' : !window ? 'INVALID_WINDOW' : !config ? 'NOT_CONFIGURED' : 'INVALID_CONFIG',
      metrics: {}, serverTiming: { status: 'UNAVAILABLE', metrics: {} }, changes: {} }
  }
  const grid = usageGrid(window, config.step)
  const rateWindowSeconds = Math.max(120, config.maxAge * 2)
  const details = { ...base, stepSeconds: config.step, maxAgeSeconds: config.maxAge, rateWindowSeconds }
  const metrics = {}
  const handlerMetrics = {}
  const usageMetrics = { ...METRICS, cpuSeconds: ['process_cpu_seconds_total', 'seconds'] }
  let up = new Map()

  async function collect(key, unit, rateLimited, handler = false) {
    const eligible = rateLimited ? grid.points.filter(point => point.t - rateWindowSeconds >= grid.start) : grid.points
    const allowed = new Set(eligible.map(point => point.t))
    let result = { code: 'INSUFFICIENT_WINDOW', values: new Map() }
    if (eligible.length) {
      result = signal?.aborted ? { code: 'CANCELLED', values: new Map() } :
        await range(config, key, { start: eligible[0].t, end: grid.end, points: eligible }, signal, fetcher, { notBefore: grid.start })
    }
    if (key === 'up') {
      up = result.values
    }
    const points = grid.points.map(({ t, phase }, index) => {
      const at = new Date(t * 1000).toISOString()
      if (!allowed.has(t)) {
        return { at, phase, value: null, reason: 'LOOKBACK_OUTSIDE_WINDOW' }
      }
      const count = handlerMetrics.requestsPerSecond?.points[index]?.value
      const noTraffic = handler && key !== 'requestsPerSecond' && count === 0 && up.get(t) === 1
      const valid = key === 'up' || (up.get(t) === 1 && (!handler || key === 'requestsPerSecond' || count > 0))
      return { at, phase, value: valid ? result.values.get(t) ?? null : null, ...(noTraffic ? { reason: 'NO_TRAFFIC' } : {}) }
    })
    const included = points.filter(point => point.reason !== 'LOOKBACK_OUTSIDE_WINDOW')
    return { unit, code: result.code, points, excludedLookback: points.length - included.length,
      summary: summarize(included, 'measure') }
  }

  for (const [key, [, unit]] of Object.entries(usageMetrics)) {
    metrics[key] = await collect(key, unit, key === 'cpu')
  }
  for (const [key, unit] of Object.entries(HANDLER_METRICS)) {
    handlerMetrics[key] = await collect(key, unit, true, true)
  }
  function complete(metric, handler = false) {
    return metric.summary.expected > 0 && (metric.code === 'OK' || (handler && metric.code === 'NO_DATA')) &&
      metric.points.every(point => point.value !== null || point.reason === 'LOOKBACK_OUTSIDE_WINDOW' ||
        (handler && point.reason === 'NO_TRAFFIC'))
  }
  const any = rows => rows.some(metric => metric.points.some(point => point.value !== null))
  const resources = Object.values(metrics)
  const timings = Object.values(handlerMetrics)
  const resourceStatus = resources.every(metric => complete(metric)) && metrics.up.points.every(point => point.value === 1)
    ? 'COMPLETE' : any(resources) ? 'PARTIAL' : 'UNAVAILABLE'
  const timingStatus = timings.every(metric => complete(metric, true)) ? 'COMPLETE' : any(timings) ? 'PARTIAL' : 'UNAVAILABLE'
  const changes = Object.fromEntries(['db', 'wal', 'cpuSeconds', 'gcCount', 'gcPause'].map(key =>
    [key, observedChange(metrics[key], metrics.uptime, !['db', 'wal'].includes(key))]))
  const status = resourceStatus === 'COMPLETE' && timingStatus === 'COMPLETE' ? 'COMPLETE' :
    resourceStatus === 'UNAVAILABLE' && timingStatus === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'PARTIAL'
  return { ...details, status, reason: signal?.aborted ? 'CANCELLED' : status === 'COMPLETE' ? 'OK' : 'MISSING_OR_INSUFFICIENT_SAMPLES',
    resourceStatus, metrics, serverTiming: { status: timingStatus, metrics: handlerMetrics }, changes }
}
