import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileUsagePlan } from '../src/usage-plan.mjs'
import { summarizeUsageNetwork } from '../src/usage-network.mjs'
import { USAGE_NETWORK_LIMIT } from '../src/network.mjs'
import { compileU01Manifest } from '../src/u01-manifest.mjs'
import { buildU01BrowserCohortReport, buildUsageCohortReport, buildUsageCohortFailureDiagnostic, USAGE_FIXTURE_PROFILES, maintenanceOperations } from '../src/usage-cohort-report.mjs'
import { collectUsageCohortPrometheus, prometheusConfig } from '../src/prometheus.mjs'

const epoch = Date.parse('2026-12-25T00:00:00.000Z')
const at = ms => new Date(epoch + ms).toISOString()
function evidence(size, measureMs = 300000, manifest, fixtureProfile = USAGE_FIXTURE_PROFILES.published) {
  const plan = manifest?.plan ?? compileUsagePlan({ version: 1, workers: 5, variablesPerEnvironment: size, blocksPerWorker: 1,
    seed: 42, paceMs: 250, warmupMs: 1000, cooldownMs: 1000 })
  const phases = [['prepare', 0, 1000], ['warmup', 1000, 2000], ['measure', 2000, 2000 + measureMs],
    ['cooldown', 2000 + measureMs, 3000 + measureMs], ['cleanup', 3000 + measureMs, 4000 + measureMs]]
    .map(([name, start, end]) => ({ name, startedAt: at(start), endedAt: at(end), elapsedMs: end - start }))
  const events = [], actions = [], workers = []
  for (const { worker, actions: planned } of plan.workers) {
    const runId = '00000000-0000-4000-8000-00000000000' + worker
    const rows = []
    for (const task of planned) {
      const start = 2100 + (task.index - 1) * 500
      const elapsedMs = 10 * worker
      actions.push({ worker, ...task, status: 'PASS', elapsedMs, startedAt: at(start), endedAt: at(start + elapsedMs) })
      const add = (trafficClass, count, method = 'POST', group = 'variables') => {
        for (let i = 0; i < count; i += 1) {
          rows.push({ worker, logicalIndex: task.index, trafficClass, method, group,
            outcome: '2xx', elapsedMs: worker, startedAt: at(start), endedAt: at(start + worker) })
        }
      }
      add('business_task', 1)
      if (task.family === 'variable_write') {
        add('verification', 1)
      }
      if (task.family === 'import') {
        add('verification', size + 2)
        for (const op of maintenanceOperations(fixtureProfile)) {
          const [method, group] = op.split(' ')
          add('fixture_maintenance', 2, method, group)
        }
      }
    }
    events.push({ event: 'START', worker, runId, startedAt: at(0), scenario: manifest ? 'usage_u01_fixture_cohort' : size === 100 ? 'usage_large_measured_cohort' : 'usage_measured_cohort' },
      { event: 'USAGE_NETWORK', worker, runId, ...summarizeUsageNetwork({ records: rows, limit: USAGE_NETWORK_LIMIT,
        dropped: 0, unfinished: 0, overlap: 0, preWindowDropped: 0, scopeActiveAtClose: false,
        windowStartedAt: at(2000 + worker), windowEndedAt: at(2000 + measureMs - worker) }) },
      { event: 'END', worker, runId, status: 'PASS', code: 'OK', startedAt: at(0), endedAt: at(4000 + measureMs) })
    workers.push({ worker, ready: true, verified: true, cleaned: true, status: 'PASS' })
  }
  const count = plan.totalPlannedActions
  const result = { status: 'PASS', workers, claimed: { projects: workers.length * 2, environments: workers.length * 4,
    variables: workers.length * (size * 4 + plan.config.blocksPerWorker * 20) },
    schedule: { status: 'PASS', reason: 'PLAN_COMPLETE', recoveryRequired: false,
      measureLimitMs: manifest?.measurement.admissionLimitMs ?? 360000, plannedActions: count,
      peakInFlight: workers.length, phases, actions, summary: { total: count, passed: count, failed: 0 } } }
  if (manifest) {
    Object.assign(result, { kind: 'u01-callback-cohort', planSha256: manifest.planSha256, manifestSha256: manifest.manifestSha256,
      ownershipComplete: true, measurement: { source: 'CALLBACK_ONLY', elapsedMs: measureMs, durationStatus: 'IN_RANGE' },
      targetAuthorization: 'NOT_GRANTED', performanceAcceptance: 'NOT_ESTABLISHED',
      blocks: workers.flatMap(({ worker }) => Array.from({ length: plan.config.blocksPerWorker }, (_, index) =>
        ({ worker, block: index + 1, planned: 100, settled: 100, passed: 100, status: 'COMPLETE' }))) })
  }
  return { events, result }
}
test('cohort report pools actual sample percentiles and intersects five observer windows', () => {
  for (const size of [10, 100]) {
    const { result, events } = evidence(size)
    const report = buildUsageCohortReport(result, events, size)
    assert.equal(report.status, 'PASS')
    assert.deepEqual([report.window.startedAt, report.window.endedAt], [at(2005), at(301995)])
    assert.equal(report.workers.length, 5)
    assert.equal(report.logicalActions.latencyMs.p95, 50)
    assert.equal(report.logicalActions.latencyMs.p50, 30)
    assert.equal(report.http.summary.latencyMs.p95, 5)
    assert.equal(report.http.byTrafficClass.business_task.total, 500)
    assert.equal(report.http.byTrafficClass.verification.total, size === 100 ? 2600 : 350)
    assert.equal(report.http.byTrafficClass.fixture_maintenance.total, 200)
    assert.equal(report.http.byTrafficClass.unattributed.total, 0)
    assert.equal(report.families.import.total, 25)
    assert.ok(report.workers.every(row => row.finalized && row.cleanup === 'COORDINATOR_VERIFIED'))
    assert.ok(!JSON.stringify(report).includes('logicalIndex'))
  }
})

test('cohort report fails closed on mismatched plan, worker, window, traffic and finalization', async () => {
  const cases = [
    ({ result }) => { result.schedule.actions[0].variant = 'wrong' },
    ({ result }) => { result.workers[0].cleaned = false },
    ({ events }) => { events[2].status = 'FAIL' },
    ({ events }) => { events[1].records[0].worker = 2 },
    ({ events }) => { events[1].records[0].trafficClass = 'unattributed' },
    ({ events }) => { events[1].windowStartedAt = at(5000) },
    ({ events }) => { events[1].dropped = 1 },
    ({ events }) => { events[1].byTrafficClass.verification.total = 999 },
    ({ events }) => { events[3].runId = events[0].runId },
    ({ result }) => { result.claimed.variables = 300 },
  ]
  for (const modify of cases) {
    const input = evidence(100)
    modify(input)
    assert.equal(buildUsageCohortReport(input.result, input.events, 100).status, 'FAIL')
    const monitor = await collectUsageCohortPrometheus({}, input.result, input.events, 100, { fetcher: () => assert.fail('network') })
    assert.equal(monitor.reason, 'INVALID_WINDOW')
  }
})

test('cohort monitor only queries from common window and excludes outside rate lookbacks', async () => {
  const config = prometheusConfig({ ENVSHELF_PERF_PROMETHEUS_URL: 'https://monitor.example.test/prom',
    ENVSHELF_PERF_PROMETHEUS_INSTANCE: 'synthetic', ENVSHELF_PERF_PROMETHEUS_STEP_SECONDS: '15',
    ENVSHELF_PERF_PROMETHEUS_MAX_AGE_SECONDS: '15' })
  for (const duration of [60000, 300000]) {
    const { result, events } = evidence(10, duration)
    let calls = 0
    const observed = await collectUsageCohortPrometheus(config, result, events, 10, { fetcher: async url => {
      calls += 1
      const q = url.searchParams.get('query')
      const from = Number(url.searchParams.get('start')), until = Number(url.searchParams.get('end'))
      const first = Math.ceil(Date.parse(at(2005)) / 1000)
      assert.equal(from, first + (q.includes('rate(') ? 120 : 0))
      assert.equal(until, Math.ceil(Date.parse(at(2000 + duration - 5)) / 1000) - 1)
      const values = []
      for (let t = from; t <= until; t += 15) {
        values.push([t, q.startsWith('(up{') ? '1' : String(t - first + 100)])
      }
      return new Response(JSON.stringify({ status: 'success', data: { resultType: 'matrix',
        result: [{ metric: { job: 'envshelf', instance: 'synthetic' }, values }] } }))
    } })
    assert.equal(observed.status, duration === 60000 ? 'PARTIAL' : 'COMPLETE')
    assert.equal(calls, duration === 60000 ? 11 : 15)
    assert.equal(observed.window.runIds.length, 5)
    assert.ok(!JSON.stringify(observed).includes('monitor.example.test'))
  }
})

test('failed cohort diagnostic retains per-worker task and traffic counts without accepting partial work', () => {
  const { result, events } = evidence(100)
  result.status = 'FAIL'
  result.schedule.status = 'FAIL'
  result.schedule.reason = 'MEASURE_LIMIT'
  result.schedule.actions = result.schedule.actions.filter(row => row.index <= row.worker * 10)
  result.workers[4].cleaned = false
  for (const event of events.filter(row => row.event === 'USAGE_NETWORK')) {
    Object.assign(event, summarizeUsageNetwork({ ...event,
      records: event.records.filter(row => row.logicalIndex <= event.worker * 10) }))
  }
  events.find(row => row.event === 'USAGE_NETWORK' && row.worker === 5).records[0].secret = 'PRIVATE_TEST_VALUE'
  const diagnostic = buildUsageCohortFailureDiagnostic(result, events, 100)
  assert.equal(diagnostic.status, 'FAIL')
  assert.equal(diagnostic.reason, 'MEASURE_LIMIT')
  assert.equal(diagnostic.planned, 500)
  assert.equal(diagnostic.settled, 150)
  assert.equal(diagnostic.passed, 150)
  assert.equal(diagnostic.failed, 0)
  assert.deepEqual(diagnostic.workers.map(row => row.notAdmitted), [90, 80, 70, 60, 50])
  assert.equal(diagnostic.workers[4].last.index, 50)
  assert.equal(diagnostic.workers[4].observedState.cleaned, false)
  for (const row of diagnostic.workers) {
    const network = events.find(event => event.event === 'USAGE_NETWORK' && event.worker === row.worker)
    assert.equal(row.http.total, network.records.length)
    assert.equal(row.http.traffic.verification, network.records.filter(record => record.trafficClass === 'verification').length)
  }
  assert.ok(!JSON.stringify(diagnostic).includes('PRIVATE_TEST_VALUE'))
  assert.ok(!JSON.stringify(diagnostic).includes('records'))
  assert.equal(buildUsageCohortReport(result, events, 100).status, 'FAIL')
})

test('failed cohort diagnostic excludes arbitrary strings, bad task evidence and missing or duplicate observers', () => {
  const { result, events } = evidence(10)
  result.status = 'FAIL'
  result.schedule.reason = 'PRIVATE_REASON'
  result.schedule.actions[0].variant = 'PRIVATE_VARIANT'
  const observer = events.find(row => row.event === 'USAGE_NETWORK' && row.worker === 2)
  events.push(observer)
  const remaining = events.filter(row => !(row.event === 'USAGE_NETWORK' && row.worker === 3))
  const diagnostic = buildUsageCohortFailureDiagnostic(result, remaining, 10)
  assert.equal(diagnostic.status, 'FAIL')
  assert.equal(diagnostic.reason, 'UNKNOWN')
  assert.equal(diagnostic.evidence, 'PARTIAL')
  assert.equal(diagnostic.settled, null)
  assert.equal(diagnostic.workers[0].settled, null)
  assert.equal(diagnostic.workers[0].last, null)
  assert.equal(diagnostic.workers[1].http.status, 'UNAVAILABLE')
  assert.equal(diagnostic.workers[2].http.status, 'UNAVAILABLE')
  assert.ok(!JSON.stringify(diagnostic).includes('PRIVATE_'))
  assert.equal(buildUsageCohortFailureDiagnostic({ status: 'PASS' }, [], 10).evidence, 'UNAVAILABLE')
})

function u01Evidence(profile = 'U01-D', measureMs = 615000, fixtureProfile = USAGE_FIXTURE_PROFILES.published) {
  const input = { version: 1, profile, blocksPerWorker: 3, seed: 42, paceMs: 250, warmupMs: 1000, cooldownMs: 1000,
    targetMeasureMs: 615000, measureLimitMs: 900000,
    target: { scope: 'isolated-disposable', originSha256: 'a'.repeat(64), imageDigest: 'sha256:' + 'b'.repeat(64),
      revision: 'c'.repeat(40), volumeSha256: 'd'.repeat(64) },
    monitor: { originSha256: 'e'.repeat(64), labelsSha256: 'f'.repeat(64) } }
  const manifest = compileU01Manifest(input)
  return { input, ...evidence(manifest.plan.config.variablesPerEnvironment, measureMs, manifest, fixtureProfile) }
}

test('U01 observer reconciliation accepts complete bounded one and five-worker three-block event samples', () => {
  for (const profile of ['U01-A', 'U01-D']) {
    const { input, result, events } = u01Evidence(profile)
    const report = buildU01BrowserCohortReport(input, result, events)
    const count = profile === 'U01-A' ? 300 : 1500
    assert.equal(report.status, 'PASS')
    assert.equal(report.window.logicalActions, count)
    assert.equal(report.blocks.length, count / 100)
    assert.equal(report.http.byTrafficClass.verification.total, count / 100 * (profile === 'U01-A' ? 70 : 520))
    assert.equal(report.http.byTrafficClass.fixture_maintenance.total, count / 100 * 40)
    assert.equal(report.performanceAcceptance, 'NOT_ESTABLISHED')
    assert.equal(report.targetAuthorization, 'NOT_GRANTED')
    assert.equal(report.manifestSha256, result.manifestSha256)
    assert.equal(buildUsageCohortReport(result, events, 100).status, 'FAIL')
  }
})

test('U01 observer reconciliation rejects incomplete or inconsistent manifest, worker, task and duration evidence', () => {
  const cases = [
    ({ input }) => { input.seed = 43 },
    ({ result }) => { result.blocks[1].passed = 99 },
    ({ result }) => { result.measurement.elapsedMs = 610000 },
    ({ result }) => { result.schedule.measureLimitMs = 360000 },
    ({ result }) => { result.schedule.actions.find(row => row.index === 101).block = 1 },
    ({ events }) => { events[3].runId = events[0].runId },
    ({ events }) => { events[1].windowEndedAt = at(590000) },
    ({ events }) => { events[1].overlap = 1 },
    ({ events }) => { events[1].records[0].logicalIndex = 301 },
    ({ events }) => { events[1].records[0].trafficClass = 'unattributed' },
  ]
  for (const change of cases) {
    const data = u01Evidence()
    change(data)
    assert.equal(buildU01BrowserCohortReport(data.input, data.result, data.events).status, 'FAIL')
  }
  const tooShort = u01Evidence('U01-A', 600000)
  assert.equal(buildU01BrowserCohortReport(tooShort.input, tooShort.result, tooShort.events).status, 'FAIL')
})

test('U01 observer reconciliation rejects a missing block request even when total traffic is unchanged', () => {
  const { input, result, events } = u01Evidence()
  const network = events[1]
  const row = network.records.find(item => item.logicalIndex <= 100 && item.trafficClass === 'verification')
  const task = result.schedule.actions.find(item => item.worker === 1 && item.index === 101)
  Object.assign(row, { logicalIndex: task.index, startedAt: task.startedAt, endedAt: task.startedAt })
  assert.equal(buildU01BrowserCohortReport(input, result, events).status, 'FAIL')
})


test('native maintenance uses exact scoped refresh operations; historical profile remains strict', async () => {
  const native = USAGE_FIXTURE_PROFILES.native
  const old = USAGE_FIXTURE_PROFILES.published
  for (const size of [10, 100]) {
    const { result, events } = evidence(size, 300000, undefined, native)
    const report = buildUsageCohortReport(result, events, size, native)
    assert.equal(report.status, 'PASS')
    assert.equal(report.fixtureProfile, native)
    assert.equal(report.http.byTrafficClass.fixture_maintenance.total, 150)
    assert.equal(buildUsageCohortReport(result, events, size, old).status, 'FAIL')
    assert.equal(buildUsageCohortReport(result, events, size, 'unknown').status, 'FAIL')
    assert.equal((await collectUsageCohortPrometheus(undefined, result, events, size, { fixtureProfile: native })).reason, 'NOT_CONFIGURED')
    const row = events[1].records.find(item => item.trafficClass === 'fixture_maintenance' && item.method === 'GET')
    row.group = 'projects'
    assert.equal(buildUsageCohortReport(result, events, size, native).status, 'FAIL')
  }
  const { result, events } = evidence(10)
  assert.equal(buildUsageCohortReport(result, events, 10, native).status, 'FAIL')
  const row = events[1].records.find(item => item.trafficClass === 'fixture_maintenance' && item.group === 'projects')
  row.group = 'variables'
  assert.equal(buildUsageCohortReport(result, events, 10, old).status, 'FAIL')
})

test('U01 native per-block and per-task maintenance counts cannot compensate across tasks', () => {
  const native = USAGE_FIXTURE_PROFILES.native
  for (const profile of ['U01-B', 'U01-C']) {
    const { input, result, events } = u01Evidence(profile, 615000, native)
    const report = buildU01BrowserCohortReport(input, result, events, native)
    assert.equal(report.status, 'PASS')
    assert.equal(report.http.byTrafficClass.fixture_maintenance.total, (profile === 'U01-B' ? 3 : 15) * 30)
    assert.equal(buildU01BrowserCohortReport(input, result, events).status, 'FAIL')
    const row = events[1].records.find(item => item.trafficClass === 'fixture_maintenance')
    const task = result.schedule.actions.find(item => item.worker === 1 && item.index !== row.logicalIndex && item.family === 'import' && item.block === 1)
    Object.assign(row, { logicalIndex: task.index, startedAt: task.startedAt, endedAt: task.startedAt })
    assert.equal(buildU01BrowserCohortReport(input, result, events, native).status, 'FAIL')
  }
})
