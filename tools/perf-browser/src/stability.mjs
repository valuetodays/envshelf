import { actionStats } from './report.mjs'

// A compact time-bucket view of the existing evidence, not another workload.
// Cycles are attributed by admission time; HTTP/action latencies use successful
// records beginning in each bucket. Drain is included in the last bucket.
const WINDOW_MS = 300000
const METRICS = ['up', 'uptime', 'cpu', 'rss', 'heap', 'goroutines', 'db', 'wal', 'inFlight', 'gcCount', 'gcPause']

export function stabilityEvidence(plan, report, monitoring) {
  const start = Date.parse(report.phases?.active)
  const end = Date.parse(report.phases?.cooldown)
  const duration = plan.durationMs
  const validWindow = Number.isFinite(start) && Number.isFinite(end) && end >= start &&
    [1800000, 3600000, 7200000].includes(duration)
  const count = validWindow ? Math.min(duration / WINDOW_MS, Math.max(1, Math.ceil((end - start) / WINDOW_MS))) : 0
  const buckets = Array.from({ length: count }, (_, index) => {
    const from = start + index * WINDOW_MS
    const until = index === count - 1 ? end : from + WINDOW_MS
    return { startedAt: new Date(from).toISOString(), endedAt: new Date(until).toISOString(),
      elapsedSeconds: (until - from) / 1000, cycles: { started: 0, passed: 0, failed: 0 },
      metrics: {}, actions: [], network: [], samples: {} }
  })
  const bucketFor = at => {
    const t = Date.parse(at)
    if (!validWindow || t < start || t > end || !Number.isFinite(t)) {
      return undefined
    }
    return buckets[Math.min(count - 1, Math.floor((t - start) / WINDOW_MS))]
  }
  for (const cycle of report.cycles ?? []) {
    const b = bucketFor(cycle.startedAt)
    if (b) {
      b.cycles.started++
      b.cycles.passed += Number(cycle.status === 'PASS')
      b.cycles.failed += Number(cycle.status === 'FAIL')
    }
  }
  for (const action of report.actionRecords ?? []) {
    bucketFor(action.startedAt)?.actions.push(action)
  }
  for (const row of report.network?.records ?? []) {
    bucketFor(row.startedAt)?.network.push({ elapsedMs: row.elapsedMs, status: row.outcome === '2xx' ? 'PASS' : 'FAIL' })
  }
  const summarize = values => {
    const numeric = values.filter(v => typeof v === 'number' && Number.isFinite(v))
    return { samples: numeric.length, missing: values.length - numeric.length,
      min: numeric.length ? Math.min(...numeric) : null, max: numeric.length ? Math.max(...numeric) : null,
      mean: numeric.length ? numeric.reduce((a, b) => a + b, 0) / numeric.length : null,
      last: values.at(-1) ?? null }
  }
  const series = { ...monitoring?.metrics, ...monitoring?.serverTiming?.metrics }
  const keys = [...METRICS, 'requestsPerSecond', 'meanSeconds', 'p95Seconds']
  for (const key of keys) {
    for (const point of series[key]?.points ?? []) {
      if (point.phase === 'active') {
        const b = bucketFor(point.at)
        if (b) {
          (b.samples[key] ??= []).push(point.value)
        }
      }
    }
  }
  const uptime = monitoring?.metrics?.uptime?.points ?? []
  const available = monitoring?.metrics?.up?.points ?? []
  const processContinuous = uptime.length > 1 && uptime.every((p, i) =>
    typeof p.value === 'number' && Number.isFinite(p.value) && (!i || p.value >= uptime[i - 1].value)) &&
    available.length === uptime.length && available.every(p => p.value === 1)
  const c = report.cleanup ?? {}
  const final = report.sessionFinalizations ?? []
  const checks = {
    duration: validWindow && end - start >= duration && report.scheduler?.reason === 'DURATION_LIMIT',
    workload: report.status === 'PASS' && report.evidence?.complete === true &&
      report.scheduler?.failed === 0 && report.scheduler?.peakConcurrency === plan.concurrency &&
      buckets.reduce((n, b) => n + b.cycles.started, 0) === report.scheduler?.started &&
      buckets.reduce((n, b) => n + b.cycles.passed, 0) === report.scheduler?.passed,
    cleanup: c.COMPLETE === report.scheduler?.started && report.scheduler?.started > 0,
    network: report.network?.status === 'COMPLETE' && report.network.outcomes?.['5xx'] === 0 &&
      report.network.outcomes?.failed === 0,
    finalization: final.length === plan.concurrency && final.every(f => f.status === 'PASS' &&
      f.network?.dropped === 0 && f.network?.unfinished === 0),
    runtime: report.targetInfo?.status === 'COMPLETE',
    monitoring: monitoring?.status === 'COMPLETE' && monitoring.serverTiming?.status === 'COMPLETE',
    processContinuous,
  }
  const complete = Object.values(checks).every(Boolean)
  return { schemaVersion: 1, workloadId: report.workloadId, profile: 'stability', durationMs: duration,
    intervalMs: 30000, status: complete ? 'COMPLETE' : 'PARTIAL', checks,
    windowSeconds: WINDOW_MS / 1000, buckets: buckets.map(({ samples, actions, network, ...b }) => ({
      ...b, cyclesPerMinute: b.elapsedSeconds > 0 ? b.cycles.passed * 60 / b.elapsedSeconds : null,
      actions: actionStats(actions), http: actionStats(network),
      metrics: Object.fromEntries(keys.map(k => [k, { unit: series[k]?.unit ?? null, ...summarize(samples[k] ?? []) }])),
    })) }
}
