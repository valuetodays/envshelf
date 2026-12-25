import { actionStats } from './report.mjs'
import { summarizeUsageNetwork } from './usage-network.mjs'
import { compileUsagePlan, USAGE_WEIGHTS, USAGE_PHASES } from './usage-plan.mjs'
import { NETWORK_GROUPS, NETWORK_METHODS, USAGE_NETWORK_LIMIT, USAGE_TRAFFIC_CLASSES } from './network.mjs'

const validUtc = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value
const validId = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
const duration = value => Number.isSafeInteger(value) && value >= 0
const taskFields = ({ worker, index, block, family, variant }) => [worker, index, block, family, variant]
const familyStats = rows => Object.fromEntries(Object.keys(USAGE_WEIGHTS).map(family =>
  [family, actionStats(rows.filter(row => row.family === family))]))
function networkStats(rows, from, until, limit) {
  const { summary, byOperation, byTrafficClass } = summarizeUsageNetwork({ records: rows,
    windowStartedAt: from, windowEndedAt: until, limit, dropped: 0, unfinished: 0,
    overlap: 0, preWindowDropped: 0, scopeActiveAtClose: false })
  return { summary, byOperation, byTrafficClass }
}

// Only the closed measured profiles are accepted. Build a bounded redacted
// report from actual task/request samples, not mean-of-worker percentiles.
// Missing or contradictory evidence cannot yield a passing report or window.
export function buildUsageCohortReport(result, events, size) {
  const fail = { schemaVersion: 1, kind: 'usage-cohort-report', status: 'FAIL', reason: 'INVALID_COHORT_EVIDENCE', window: null }
  if (![10, 100].includes(size) || !Array.isArray(events) || events.length > 50000 ||
      result?.status !== 'PASS' || !Array.isArray(result.workers) || result.workers.length !== 5 ||
      result.claimed?.projects !== 10 || result.claimed?.environments !== 20 || result.claimed?.variables !== size * 20 + 100) {
    return fail
  }
  const schedule = result.schedule
  if (schedule?.status !== 'PASS' || schedule.reason !== 'PLAN_COMPLETE' || schedule.recoveryRequired !== false ||
      schedule.plannedActions !== 500 || schedule.measureLimitMs !== 360000 || schedule.peakInFlight !== 5 ||
      !Array.isArray(schedule.actions) || schedule.actions.length !== 500 ||
      schedule.summary?.passed !== 500 || schedule.summary.total !== 500 || schedule.summary.failed !== 0 ||
      !Array.isArray(schedule.phases) || schedule.phases.length !== USAGE_PHASES.length ||
      !schedule.phases.every((phase, index) => phase?.name === USAGE_PHASES[index] &&
        validUtc(phase.startedAt) && validUtc(phase.endedAt) && duration(phase.elapsedMs) &&
        phase.startedAt <= phase.endedAt && (index === 0 || schedule.phases[index - 1].endedAt <= phase.startedAt))) {
    return fail
  }
  const measure = schedule.phases[2]
  const plan = compileUsagePlan({ version: 1, workers: 5, variablesPerEnvironment: size, blocksPerWorker: 1,
    seed: 42, paceMs: 250, warmupMs: 1000, cooldownMs: 1000 })
  const starts = events.filter(row => row?.event === 'START')
  const ends = events.filter(row => row?.event === 'END')
  const networks = events.filter(row => row?.event === 'USAGE_NETWORK')
  if ([starts, ends, networks].some(rows => rows.length !== 5) || new Set(starts.map(row => row.runId)).size !== 5) {
    return fail
  }
  const workers = []
  const pooled = []
  for (const { worker, actions } of plan.workers) {
    const state = result.workers.filter(row => row?.worker === worker)
    const own = rows => rows.filter(row => row?.worker === worker)
    const [start] = own(starts)
    const [end] = own(ends)
    const [network] = own(networks)
    const tasks = own(schedule.actions)
    if (state.length !== 1 || state[0].ready !== true || state[0].verified !== true || state[0].cleaned !== true || state[0].status !== 'PASS' ||
        [starts, ends, networks].some(rows => own(rows).length !== 1) || !validId(start.runId) ||
        start.scenario !== (size === 100 ? 'usage_large_measured_cohort' : 'usage_measured_cohort') ||
        end.runId !== start.runId || end.status !== 'PASS' || end.code !== 'OK' ||
        network.runId !== start.runId || network.status !== 'COMPLETE' || network.kind !== 'usage-network' ||
        network.limit !== USAGE_NETWORK_LIMIT || network.dropped !== 0 || network.unfinished !== 0 ||
        network.overlap !== 0 || network.preWindowDropped !== 0 || network.scopeActiveAtClose !== false ||
        ![start.startedAt, end.startedAt, end.endedAt, network.windowStartedAt, network.windowEndedAt].every(validUtc) ||
        end.startedAt !== start.startedAt || start.startedAt > network.windowStartedAt || end.endedAt < network.windowEndedAt ||
        network.windowStartedAt < measure.startedAt || network.windowEndedAt > measure.endedAt ||
        network.windowStartedAt >= network.windowEndedAt || tasks.length !== 100 ||
        !tasks.every((task, i) => JSON.stringify(taskFields(task)) === JSON.stringify(taskFields({ worker, ...actions[i] })) &&
          task.status === 'PASS' && duration(task.elapsedMs) && validUtc(task.startedAt) && validUtc(task.endedAt) &&
          network.windowStartedAt <= task.startedAt && task.startedAt <= task.endedAt && task.endedAt <= network.windowEndedAt &&
          (i === 0 || tasks[i - 1].endedAt <= task.startedAt))) {
      return fail
    }
    const records = network.records
    if (!Array.isArray(records) || !records.length || records.length > USAGE_NETWORK_LIMIT ||
        network.observedStarts !== records.length || network.summary?.total !== records.length ||
        network.summary.passed !== records.length || network.summary.failed !== 0 ||
        !records.every(row => row && row.worker === worker && row.outcome === '2xx' && duration(row.elapsedMs) &&
          NETWORK_GROUPS.includes(row.group) && row.group !== 'auth' && NETWORK_METHODS.includes(row.method) &&
          USAGE_TRAFFIC_CLASSES.includes(row.trafficClass) && row.trafficClass !== 'unattributed' &&
          Number.isInteger(row.logicalIndex) && tasks[row.logicalIndex - 1] &&
          validUtc(row.startedAt) && validUtc(row.endedAt) && tasks[row.logicalIndex - 1].startedAt <= row.startedAt &&
          row.startedAt <= row.endedAt && row.endedAt <= tasks[row.logicalIndex - 1].endedAt)) {
      return fail
    }
    const stats = networkStats(records, network.windowStartedAt, network.windowEndedAt, USAGE_NETWORK_LIMIT)
    if (stats.byTrafficClass.verification.total !== 10 + 5 * (size + 2) || stats.byTrafficClass.fixture_maintenance.total !== 40 ||
        USAGE_TRAFFIC_CLASSES.some(kind => stats.byTrafficClass[kind].total !== network.byTrafficClass?.[kind]?.total)) {
      return fail
    }
    pooled.push(...records)
    workers.push({ worker, runId: start.runId, startedAt: network.windowStartedAt, endedAt: network.windowEndedAt,
      logicalActions: actionStats(tasks), families: familyStats(tasks), http: stats, cleanup: 'COORDINATOR_VERIFIED', finalized: true })
  }
  const from = workers.map(row => row.startedAt).sort().at(-1)
  const until = workers.map(row => row.endedAt).sort()[0]
  if (from >= until || Date.parse(until) - Date.parse(from) > 1800000 ||
      schedule.actions.some(row => row.startedAt < from || row.endedAt > until) ||
      pooled.some(row => row.startedAt < from || row.endedAt > until)) {
    return fail
  }
  return { schemaVersion: 1, kind: 'usage-cohort-report', status: 'PASS', reason: 'OK', variablesPerEnvironment: size,
    window: { runIds: workers.map(row => row.runId), startedAt: from, endedAt: until, logicalActions: 500, httpRequests: pooled.length },
    peakInFlight: 5, claimed: { projects: 10, environments: 20, variables: size * 20 + 100 },
    phases: schedule.phases.map(({ name, startedAt, endedAt, elapsedMs }) => ({ name, startedAt, endedAt, elapsedMs })),
    logicalActions: actionStats(schedule.actions), families: familyStats(schedule.actions),
    http: networkStats(pooled, from, until, USAGE_NETWORK_LIMIT * 5), workers }
}

// Diagnostic-only evidence for failed fixed-profile CI runs. Never emit raw
// events, arbitrary strings, resource identities, URLs or request records.
// This is deliberately not a performance report or an acceptance result.
export function buildUsageCohortFailureDiagnostic(result, events, size) {
  const invalid = { schemaVersion: 1, kind: 'usage-cohort-failure-diagnostic', status: 'FAIL', evidence: 'UNAVAILABLE' }
  if (![10, 100].includes(size) || result?.status !== 'FAIL' || !Array.isArray(events) || events.length > 50000) {
    return invalid
  }
  const schedule = result.schedule
  const reasons = ['CANCELLED', 'MEASUREMENT_FAILED', 'SCHEDULER_FAILED', 'PREPARE_FAILED', 'ACTION_FAILED',
    'CLEANUP_FAILED', 'PLAN_COMPLETE', 'MEASURE_LIMIT', 'INCOMPLETE_PLAN']
  const count = value => duration(value) ? value : null
  const reason = reasons.includes(schedule?.reason) ? schedule.reason : 'UNKNOWN'
  const plan = compileUsagePlan({ version: 1, workers: 5, variablesPerEnvironment: size, blocksPerWorker: 1,
    seed: 42, paceMs: 250, warmupMs: 1000, cooldownMs: 1000 })
  const actions = schedule?.actions
  const validRows = Array.isArray(actions) && actions.length <= 500 && actions.every(row =>
    row && Number.isInteger(row.worker) && row.worker >= 1 && row.worker <= 5)
  const knownState = result.workers
  const workers = plan.workers.map(({ worker, actions: expected }) => {
    const state = Array.isArray(knownState) ? knownState.filter(row => row?.worker === worker) : []
    const own = validRows ? actions.filter(row => row.worker === worker) : []
    const valid = validRows && own.length <= expected.length && own.every((row, index) =>
      JSON.stringify(taskFields(row)) === JSON.stringify(taskFields({ worker, ...expected[index] })) &&
      ['PASS', 'FAIL'].includes(row.status) && duration(row.elapsedMs))
    const summaries = events.filter(row => row?.event === 'USAGE_NETWORK' && row.worker === worker)
    const network = summaries.length === 1 ? summaries[0] : null
    const stats = network?.summary
    const traffic = Object.fromEntries(USAGE_TRAFFIC_CLASSES.map(kind => [kind,
      count(network?.byTrafficClass?.[kind]?.total)]))
    const http = network && ['COMPLETE', 'PARTIAL', 'UNAVAILABLE'].includes(network.status) &&
      [stats?.total, stats?.passed, stats?.failed, network.dropped, network.unfinished, network.overlap,
        ...Object.values(traffic)].every(duration) &&
      stats.passed + stats.failed === stats.total &&
      Object.values(traffic).reduce((sum, value) => sum + value, 0) === stats.total
      ? { status: network.status, total: stats.total, passed: stats.passed, failed: stats.failed,
        dropped: network.dropped, unfinished: network.unfinished, overlap: network.overlap,
        latencyMs: Object.fromEntries(['p50', 'p95', 'p99', 'max'].map(key => [key, count(stats.latencyMs?.[key])])), traffic }
      : { status: 'UNAVAILABLE' }
    const last = valid ? own.at(-1) : null
    return {
      worker, planned: expected.length,
      settled: valid ? own.length : null,
      passed: valid ? own.filter(row => row.status === 'PASS').length : null,
      failed: valid ? own.filter(row => row.status === 'FAIL').length : null,
      notAdmitted: valid ? expected.length - own.length : null,
      last: last ? { index: last.index, family: last.family, variant: last.variant, status: last.status } : null,
      families: valid ? familyStats(own) : null,
      observedState: state.length === 1 ? {
        ready: state[0].ready === true, verified: state[0].verified === true, cleaned: state[0].cleaned === true,
        status: ['PASS', 'FAIL', 'NOT_STARTED'].includes(state[0].status) ? state[0].status : 'UNKNOWN',
      } : null,
      http,
    }
  })
  const phases = Array.isArray(schedule?.phases) && schedule.phases.length <= USAGE_PHASES.length &&
    schedule.phases.every((row, index) => row && row.name === USAGE_PHASES[index] && duration(row.elapsedMs))
    ? schedule.phases.map(({ name, elapsedMs }) => ({ name, elapsedMs })) : null
  const validTasks = workers.every(row => row.settled !== null)
  return {
    schemaVersion: 1, kind: 'usage-cohort-failure-diagnostic', status: 'FAIL',
    evidence: validTasks ? 'OBSERVED_INCOMPLETE_OR_FAILED_RUN' : 'PARTIAL',
    reason, variablesPerEnvironment: size, measureLimitMs: count(schedule?.measureLimitMs),
    recoveryRequired: typeof schedule?.recoveryRequired === 'boolean' ? schedule.recoveryRequired : null,
    planned: plan.totalPlannedActions,
    settled: validTasks ? workers.reduce((sum, row) => sum + row.settled, 0) : null,
    passed: validTasks ? workers.reduce((sum, row) => sum + row.passed, 0) : null,
    failed: validTasks ? workers.reduce((sum, row) => sum + row.failed, 0) : null,
    phases, workers,
  }
}
