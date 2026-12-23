import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { actionStats, reportCollector } from '../src/report.mjs'

const at = '2026-12-21T00:00:00.000Z'
const identity = { workerIndex: 1, cycleIndex: 1 }
const plan = { concurrency: 1, maxCyclesPerWorker: 1 }
const result = { startedAt: at, endedAt: at, elapsedMs: 100, started: 1, passed: 1,
  failed: 0, peakConcurrency: 1, status: 'PASS', reason: 'CYCLE_LIMIT' }

test('nearest rank percentiles use only successful actions; empty stats do not invent zeros', () => {
  const records = Array.from({ length: 100 }, (_, index) => ({ status: 'PASS', elapsedMs: index + 1 }))
  records.push({ status: 'FAIL', elapsedMs: 10000 })
  const stats = actionStats(records)
  assert.equal(stats.failed, 1)
  assert.deepEqual(stats.latencyMs, { samples: 100, min: 1, max: 100, mean: 50.5, p50: 50, p95: 95, p99: 99 })
  assert.equal(actionStats([]).latencyMs.p95, null)
  assert.equal(actionStats([]).successRate, null)
  assert.equal(actionStats([{ status: 'FAIL', elapsedMs: 50 }]).latencyMs.p50, null)
})

async function example(dir, journalKind, invalidAction = false, failed = false) {
  const runId = randomUUID()
  const collector = reportCollector(plan)
  for (const phase of ['warmup', 'active', 'cooldown']) {
    collector.collect({ event: 'WORKLOAD_PHASE', phase, at })
  }
  const emit = event => collector.collect({ ...identity, runId, ...event })
  emit({ event: 'CYCLE_START', at })
  emit({ event: 'START' })
  emit({ event: 'ACTION', actionIndex: 1, action: 'login', startedAt: at, endedAt: at,
    elapsedMs: 10, status: failed ? 'FAIL' : 'PASS', code: failed ? 'RATE_LIMITED' : 'private-secret', password: 'private-secret' })
  if (invalidAction) {
    emit({ event: 'ACTION', actionIndex: 2, action: 'private-secret', startedAt: at, endedAt: at, elapsedMs: 1, status: 'PASS' })
  }
  emit({ event: 'END', status: failed ? 'FAIL' : 'PASS' })
  emit({ event: 'CYCLE_END', at, elapsedMs: 100, status: failed ? 'FAIL' : 'PASS' })
  if (journalKind !== 'MISSING') {
    const journal = [{ event: 'BEGIN', runId }, { event: journalKind, runId, remaining: 0,
      projects: [{ name: 'private-secret' }], environments: [], variables: [], tokens: [] }]
    await writeFile(join(dir, 'worker-1-cycle-1.jsonl'), journal.map(item => JSON.stringify(item)).join('\n') + '\n')
  }
  return collector.finish(failed ? { ...result, status: 'FAIL', reason: 'CYCLE_FAILED', passed: 0, failed: 1 } : result, dir, randomUUID())
}

test('report summarizes cycles, operation latency and ownership; no arbitrary fields or journal contents', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-report-'))
  try {
    const report = await example(dir, 'COMPLETE')
    assert.equal(report.status, 'PASS')
    assert.equal(report.evidence.complete, true)
    assert.equal(report.actions.total, 1)
    assert.equal(report.actionRecords[0].code, 'UNKNOWN')
    assert.equal(report.byAction.login.latencyMs.p99, 10)
    assert.equal(report.cleanup.COMPLETE, 1)
    assert.ok(!JSON.stringify(report).includes('private-secret'))
    const invalid = await example(dir, 'COMPLETE', true)
    assert.equal(invalid.reason, 'REPORT_EVIDENCE_INVALID')
    assert.equal(invalid.evidence.rejected, 1)
    assert.ok(!JSON.stringify(invalid).includes('private-secret'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('missing, incomplete and recovery journals cannot produce a clean pass', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-report-'))
  try {
    for (const [kind, status] of [['MISSING', 'MISSING'], ['INTENT', 'UNCERTAIN'], ['RECOVERY_REQUIRED', 'RECOVERY_REQUIRED']]) {
      const report = await example(dir, kind)
      assert.equal(report.status, 'FAIL')
      assert.equal(report.reason, 'REPORT_EVIDENCE_INVALID')
      assert.equal(report.cleanup[status], 1)
    }
    const failed = await example(dir, 'RECOVERY_REQUIRED', false, true)
    assert.equal(failed.status, 'FAIL')
    assert.equal(failed.actions.failed, 1)
    assert.equal(failed.actionRecords[0].code, 'RATE_LIMITED')
    assert.equal(failed.actions.latencyMs.p99, null)
    assert.equal(failed.cycles[0].cleanup.knownRemaining.projects, 1)
    assert.ok(!JSON.stringify(failed).includes('private-secret'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('duration report keeps more than 1024 actions, verifies each journal, and rejects per-cycle overflow', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-duration-report-'))
  try {
    const durationPlan = { execution: 'duration', concurrency: 1, maxCyclesPerWorker: 6 }
    const collector = reportCollector(durationPlan)
    for (const phase of ['warmup', 'active', 'cooldown']) {
      collector.collect({ event: 'WORKLOAD_PHASE', phase, at })
    }
    for (let cycleIndex = 1; cycleIndex <= 6; cycleIndex += 1) {
      const runId = randomUUID()
      const identity = { workerIndex: 1, cycleIndex }
      const emit = event => collector.collect({ ...identity, runId, ...event })
      emit({ event: 'CYCLE_START', at })
      emit({ event: 'START' })
      for (let actionIndex = 1; actionIndex <= 200; actionIndex += 1) {
        emit({ event: 'ACTION', actionIndex, action: 'login', startedAt: at, endedAt: at,
          elapsedMs: actionIndex, status: 'PASS', password: 'private-secret' })
      }
      emit({ event: 'END', status: 'PASS' })
      assert.equal(await collector.verifyCycle(dir, identity), false)
      await writeFile(join(dir, 'worker-1-cycle-' + cycleIndex + '.jsonl'),
        [{ event: 'BEGIN', runId }, { event: 'COMPLETE', runId, remaining: 0 }].map(item => JSON.stringify(item)).join('\n') + '\n')
      assert.equal(await collector.verifyCycle(dir, identity), true)
      emit({ event: 'CYCLE_END', at, elapsedMs: 100, status: 'PASS' })
    }
    const report = await collector.finish({ ...result, started: 6, passed: 6, reason: 'DURATION_LIMIT' }, dir, randomUUID())
    assert.equal(report.status, 'PASS')
    assert.equal(report.cleanup.COMPLETE, 6)
    assert.equal(report.actions.total, 1200)
    assert.equal(report.actionRecords.length, 1200)
    assert.equal(report.evidence.actionLimit, 1536)
    assert.ok(!JSON.stringify(report).includes('private-secret'))

    const overflow = reportCollector(durationPlan)
    const runId = randomUUID()
    const emit = event => overflow.collect({ ...identity, runId, ...event })
    emit({ event: 'CYCLE_START', at })
    emit({ event: 'START' })
    for (let actionIndex = 1; actionIndex <= 257; actionIndex += 1) {
      emit({ event: 'ACTION', actionIndex, action: 'login', startedAt: at, endedAt: at,
        elapsedMs: 1, status: 'PASS' })
    }
    emit({ event: 'END', status: 'PASS' })
    assert.equal(await overflow.verifyCycle(dir, identity), false)
    emit({ event: 'CYCLE_END', at, elapsedMs: 100, status: 'PASS' })
    const invalid = await overflow.finish(result, dir, randomUUID())
    assert.equal(invalid.actions.total, 256)
    assert.equal(invalid.evidence.rejected, 1)
    assert.equal(invalid.status, 'FAIL')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})


test('duration report capacity covers all concurrent workers without dropping records', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-concurrent-report-'))
  try {
    const collector = reportCollector({ execution: 'duration', concurrency: 2, maxCyclesPerWorker: 1 })
    for (const phase of ['warmup', 'active', 'cooldown']) {
      collector.collect({ event: 'WORKLOAD_PHASE', phase, at })
    }
    const runIds = [randomUUID(), randomUUID()]
    for (const workerIndex of [1, 2]) {
      const identity = { workerIndex, cycleIndex: 1, runId: runIds[workerIndex - 1] }
      const emit = event => collector.collect({ ...identity, ...event })
      emit({ event: 'CYCLE_START', at })
      emit({ event: 'START' })
      for (let actionIndex = 1; actionIndex <= 256; actionIndex += 1) {
        emit({ event: 'ACTION', actionIndex, action: 'login', startedAt: at, endedAt: at, elapsedMs: 1, status: 'PASS' })
      }
      emit({ event: 'END', status: 'PASS' })
      await writeFile(join(dir, 'worker-' + workerIndex + '-cycle-1.jsonl'),
        [{ event: 'BEGIN', runId: identity.runId }, { event: 'COMPLETE', runId: identity.runId, remaining: 0 }].map(item => JSON.stringify(item)).join('\n') + '\n')
      assert.equal(await collector.verifyCycle(dir, identity), true)
      emit({ event: 'CYCLE_END', at, elapsedMs: 100, status: 'PASS' })
    }
    const report = await collector.finish({ ...result, started: 2, passed: 2, peakConcurrency: 2, reason: 'DURATION_LIMIT' }, dir, randomUUID())
    assert.equal(report.status, 'PASS')
    assert.equal(report.actions.total, 512)
    assert.equal(report.evidence.actionLimit, 512)
    assert.equal(report.cleanup.COMPLETE, 2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('network timing evidence is separate, bounded and redacted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-network-report-'))
  try {
    const runId = randomUUID()
    const collector = reportCollector(plan)
    const emit = event => collector.collect({ ...identity, runId, ...event })
    for (const phase of ['warmup', 'active', 'cooldown']) {
      emit({ event: 'WORKLOAD_PHASE', phase, at })
    }
    emit({ event: 'CYCLE_START', at })
    emit({ event: 'START' })
    emit({ event: 'ACTION', actionIndex: 1, action: 'login', startedAt: at, endedAt: at,
      elapsedMs: 100, status: 'PASS', code: 'OK' })
    const records = [
      { group: 'auth', method: 'POST', outcome: '2xx', statusCode: 200, elapsedMs: 25, startedAt: at, endedAt: at, url: 'private-secret' },
      { group: 'auth', method: 'GET', outcome: '4xx', statusCode: 429, elapsedMs: 40, startedAt: at, endedAt: at },
      { group: 'projects', method: 'GET', outcome: 'failed', failureKind: 'aborted', elapsedMs: 300, startedAt: at, endedAt: at },
      { group: 'projects', method: 'GET', outcome: 'failed', elapsedMs: 30, startedAt: at, endedAt: at },
    ]
    emit({ event: 'NETWORK', records: [{ ...records[2], failureKind: 'private-secret' }], dropped: 0, unfinished: 0 })
    emit({ event: 'NETWORK', records: [{ ...records[1], statusCode: 200 }], dropped: 0, unfinished: 0 })
    emit({ event: 'NETWORK', records, dropped: 1, unfinished: 0 })
    emit({ event: 'NETWORK', records, dropped: 0, unfinished: 0 })
    emit({ event: 'END', status: 'PASS' })
    emit({ event: 'CYCLE_END', status: 'PASS', at, elapsedMs: 100 })
    await writeFile(join(dir, 'worker-1-cycle-1.jsonl'),
      [{ event: 'BEGIN', runId }, { event: 'COMPLETE', runId, remaining: 0 }].map(r => JSON.stringify(r)).join('\n') + '\n')
    const report = await collector.finish(result, dir, randomUUID())
    assert.equal(report.status, 'PASS')
    assert.equal(report.network.status, 'PARTIAL')
    assert.equal(report.network.rejected, 3)
    assert.equal(report.network.failureKinds.aborted, 1)
    assert.equal(report.network.failureKinds.other, 1)
    assert.equal(report.network.byOperation['GET projects'].outcomes.failed, 2)
    assert.equal(report.network.byOperation['GET projects'].failureKinds.aborted, 1)
    assert.equal(report.network.records[0].statusCode, 200)
    assert.equal(report.network.records[1].statusCode, 429)
    assert.equal(report.network.records[2].failureKind, 'aborted')
    assert.equal(report.network.dropped, 1)
    assert.equal(report.network.byOperation['POST auth'].latencyMs.p95, 25)
    assert.equal(report.network.byOperation['GET auth'].outcomes['4xx'], 1)
    assert.equal(report.network.byOperation['GET auth'].latencyMs.samples, 0)
    assert.equal(report.actions.latencyMs.p95, 100)
    assert.equal(report.actionRecords[0].code, 'OK')
    assert.doesNotMatch(JSON.stringify(report), /private-secret/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

async function matrixFixture(root, { stopped = false, legacy = false } = {}) {
  const { mkdir } = await import('node:fs/promises')
  const id = 'matrix-test'
  const workers = [1, 2, 5, 10]
  const sessionMode = legacy ? 'lifecycle' : 'persistent'
  const start = new Date('2026-12-22T00:00:00Z').getTime()
  const timestamp = seconds => new Date(start + seconds * 1000).toISOString()
  const events = [{ event: 'MATRIX_START', schemaVersion: 1, matrixId: id, workers,
    startedAt: timestamp(0), ...(legacy ? {} : { sessionMode }) }]
  await mkdir(join(root, id))
  const save = (dir, name, data) => writeFile(join(dir, name + '.json'), JSON.stringify(data))
  for (const [index, n] of workers.entries()) {
    const runId = id + '-w' + n
    const dir = join(root, runId)
    const offset = index * 700
    const startedAt = timestamp(offset)
    const endedAt = timestamp(offset + 700)
    const exitCode = stopped && n === 2 ? 7 : 0
    events.push({ event: 'STAGE_START', workers: n, runId, startedAt },
      { event: 'STAGE_END', workers: n, runId, endedAt, exitCode })
    const execution = { schemaVersion: 1, runId, startedAt, endedAt, elapsedSeconds: 700, exitCode }
    if (exitCode) {
      await writeFile(join(root, runId + '.execution.json'), JSON.stringify(execution))
      events.push({ event: 'MATRIX_END', status: 'STOPPED', completedStages: 1, endedAt, exitCode })
      break
    }
    await mkdir(dir)
    const workloadId = randomUUID()
    const phases = { warmup: startedAt, active: timestamp(offset + 60), cooldown: timestamp(offset + 380) }
    const info = { schemaVersion: 1, workloadId, status: 'COMPLETE', info: {
      version: 'v-trial-20261222-03', gitCommit: 'a'.repeat(40), startedAt: timestamp(-600), secret: 'private-secret' } }
    const plan = { workloadId, concurrency: n, maxCyclesPerWorker: 240 / n, execution: 'duration',
      ...(legacy ? {} : { sessionMode }), mode: 'deployment', targetHash: 'b'.repeat(64), durationMs: 300000,
      warmupMs: 60000, cooldownMs: 300000, scenario: { seed: 42, paceMs: 250,
        counts: { variables: 0, transfer: 0, comparison: 1, token_activity: 1 } } }
    const actions = actionStats(Array.from({ length: n }, () => ({ status: 'PASS', elapsedMs: 10 })))
    const records = Array.from({ length: n }, () => ({ outcome: '2xx', ...(legacy ? {} : { statusCode: 200 }),
      secret: 'private-secret' }))
    const finalizations = legacy ? [] : Array.from({ length: n }, (_, i) => ({ workerIndex: i + 1, status: 'PASS',
      actions: [{ status: 'PASS' }, { status: 'PASS' }], network: { dropped: 0, unfinished: 0,
        records: [{ outcome: '2xx', statusCode: 204 }, { outcome: '4xx', statusCode: 401, group: 'auth', method: 'GET' }] } }))
    const report = { schemaVersion: 1, workloadId, startedAt, endedAt, phases, status: 'PASS', sessionMode,
      scheduler: { started: n, passed: n, failed: 0, peakConcurrency: n }, evidence: { complete: true, rejected: 0 },
      cleanup: { COMPLETE: n, RECOVERY_REQUIRED: 0, MISSING: 0, UNCERTAIN: 0, INVALID: 0 },
      actions, byAction: { login: actions, 'private-secret': actions },
      network: { ...actions, records, status: 'COMPLETE', observedCycles: n, expectedCycles: n,
        dropped: 0, unfinished: 0, rejected: 0, outcomes: { '1xx': 0, '2xx': n, '3xx': 0, '4xx': 0, '5xx': 0, unknown: 0, failed: 0 } },
      sessionFinalizations: finalizations, targetInfo: info }
    const metric = unit => ({ unit, code: 'OK', summary: Object.fromEntries(Object.keys(phases).map(k =>
      [k, { expected: 2, samples: 2, missing: 0, min: 1, max: 1, mean: 1, last: 1 }])) })
    const units = { up: 'boolean', uptime: 'seconds', rss: 'bytes', heap: 'bytes', goroutines: 'count',
      cpu: 'percent_one_core', db: 'bytes', wal: 'bytes', inFlight: 'count', gcCount: 'count', gcPause: 'seconds' }
    const metrics = { schemaVersion: 1, workloadId, phases, status: 'COMPLETE', stepSeconds: 30,
      maxAgeSeconds: 90, cpuRateWindowSeconds: 180,
      metrics: Object.fromEntries(Object.entries(units).map(([k, unit]) => [k, metric(unit)])),
      serverTiming: { status: 'COMPLETE', rateWindowSeconds: 180, metrics: {
        requestsPerSecond: metric('requests_per_second'), meanSeconds: metric('seconds'), p95Seconds: metric('seconds') } } }
    metrics.metrics.uptime.points = [{ value: 1 }, { value: 2 }]
    for (const [name, data] of Object.entries({ plan, info, report, metrics, execution })) {
      await save(dir, name, data)
    }
  }
  if (!stopped) {
    events.push({ event: 'MATRIX_END', status: 'COMPLETE', completedStages: 4, exitCode: 0, endedAt: timestamp(2800) })
  }
  await writeFile(join(root, id, 'matrix.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n')
  return id
}

test('offline matrix summary compares matched evidence and isolates finalization and exact statuses', async () => {
  const { summarizeMatrix, matrixMarkdown } = await import('../src/matrix-summary.mjs')
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-summary-'))
  try {
    const id = await matrixFixture(dir)
    const result = await summarizeMatrix(dir, id)
    assert.equal(result.comparable, true)
    assert.equal(result.stages[3].speedup, 10)
    assert.equal(result.stages[3].scalingEfficiency, 1)
    assert.equal(result.observedTotals.cyclesPassed, 18)
    assert.equal(result.observedTotals.finalRequests, 36)
    assert.equal(result.stages[3].workload.finalization.http.statusCodes['401'], 10)
    assert.equal(result.stages[3].workload.network.withoutStatus, 0)
    assert.ok(!JSON.stringify(result).includes('private-secret'))
    assert.ok(!matrixMarkdown(result).includes('private-secret'))
    // A report on another process is not comparable even if the runner passed.
    const { readFile } = await import('node:fs/promises')
    const path = join(dir, id + '-w10', 'info.json')
    const info = JSON.parse(await readFile(path, 'utf8'))
    info.info.gitCommit = 'c'.repeat(40)
    await writeFile(path, JSON.stringify(info))
    const mismatch = await summarizeMatrix(dir, id)
    assert.equal(mismatch.comparable, false)
    assert.equal(mismatch.conditionsMatched, false)
    assert.equal(mismatch.stages[3].speedup, null)
    assert.ok(mismatch.stages[3].issues.includes('RUNTIME_MISMATCH'))
    await rm(join(dir, id + '-w5', 'metrics.json'))
    const missing = await summarizeMatrix(dir, id)
    assert.equal(missing.stages[2].monitoring, null)
    assert.equal(missing.stages[2].evidence.metrics, 'MISSING')
    assert.ok(matrixMarkdown(missing).includes('N/A'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('offline summary preserves stopped legacy evidence without inventing exact codes or unrun stages', async () => {
  const { summarizeMatrix } = await import('../src/matrix-summary.mjs')
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-summary-'))
  try {
    const id = await matrixFixture(dir, { stopped: true, legacy: true })
    const result = await summarizeMatrix(dir, id)
    assert.equal(result.status, 'STOPPED')
    assert.equal(result.comparable, false)
    assert.deepEqual(result.stages.map(s => s.state), ['PASS', 'FAIL', 'NOT_RUN', 'NOT_RUN'])
    assert.equal(result.stages[0].workload.network.withoutStatus, 1)
    assert.deepEqual(result.stages[0].workload.network.statusCodes, {})
    assert.equal(result.stages[1].execution.exitCode, 7)
    assert.equal(result.stages[1].workload, null)
    await assert.rejects(summarizeMatrix(dir, '../private-secret'))
    const path = join(dir, id, 'matrix.jsonl')
    const { readFile } = await import('node:fs/promises')
    const raw = await readFile(path, 'utf8')
    await writeFile(path, raw.replace(id + '-w1', '../private-secret'))
    await assert.rejects(summarizeMatrix(dir, id))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('offline summary CLI refuses overwrite and preserves raw manifest', async () => {
  const { spawnSync } = await import('node:child_process')
  const { readFile } = await import('node:fs/promises')
  const { fileURLToPath } = await import('node:url')
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-summary-'))
  try {
    const id = await matrixFixture(dir)
    const output = join(dir, id)
    const manifestPath = join(output, 'matrix.jsonl')
    const raw = await readFile(manifestPath, 'utf8')
    const run = () => spawnSync(process.execPath, [fileURLToPath(new URL('../src/matrix-summary.mjs', import.meta.url)),
      dir, id, output], { encoding: 'utf8' })
    assert.equal(run().status, 0)
    const summary = await readFile(join(output, 'summary.json'), 'utf8')
    assert.equal(run().status, 1)
    assert.equal(await readFile(join(output, 'summary.json'), 'utf8'), summary)
    assert.equal(await readFile(manifestPath, 'utf8'), raw)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('stability evidence caps fail closed before another cycle is admitted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-stability-cap-'))
  try {
    const plan = { concurrency: 5, maxCyclesPerWorker: 240, profile: 'stability', execution: 'duration' }
    for (const length of [0, 1, 193]) {
      const collector = reportCollector(plan)
      const runId = randomUUID()
      for (const phase of ['warmup', 'active', 'cooldown']) {
        collector.collect({ event: 'WORKLOAD_PHASE', phase, at })
      }
      const emit = event => collector.collect({ ...identity, runId, ...event })
      emit({ event: 'CYCLE_START', at })
      emit({ event: 'START' })
      emit({ event: 'ACTION', actionIndex: 1, action: 'login', startedAt: at, endedAt: at, elapsedMs: 1, status: 'PASS' })
      const records = Array.from({ length }, () => ({ group: 'auth', method: 'GET', outcome: '2xx', statusCode: 200,
        elapsedMs: 1, startedAt: at, endedAt: at }))
      emit({ event: 'NETWORK', records, dropped: 0, unfinished: 0 })
      emit({ event: 'END', status: 'PASS' })
      await writeFile(join(dir, 'worker-1-cycle-1.jsonl'), [{ event: 'BEGIN', runId },
        { event: 'COMPLETE', runId, remaining: 0 }].map(x => JSON.stringify(x)).join('\n') + '\n')
      assert.equal(await collector.verifyCycle(dir, identity), length === 1)
      emit({ event: 'CYCLE_END', at, elapsedMs: 1, status: length === 1 ? 'PASS' : 'FAIL' })
      const out = await collector.finish({ ...result, passed: length === 1 ? 1 : 0, failed: length === 1 ? 0 : 1,
        status: length === 1 ? 'PASS' : 'FAIL' }, dir, randomUUID())
      assert.equal(out.evidence.actionLimit, 76800)
      assert.equal(out.network.perCycleLimit, 192)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('stability trend attributes cycles to admission windows and distinguishes incomplete evidence and observed restart', async () => {
  const { stabilityEvidence } = await import('../src/stability.mjs')
  const plan = { concurrency: 5, durationMs: 1800000 }
  const t = n => new Date(Date.parse(at) + n * 1000).toISOString()
  const report = { workloadId: 'synthetic', phases: { active: t(0), cooldown: t(1810) },
    status: 'PASS', evidence: { complete: true }, scheduler: { started: 5, passed: 5, failed: 0, peakConcurrency: 5, reason: 'DURATION_LIMIT' },
    cleanup: { COMPLETE: 5 }, targetInfo: { status: 'COMPLETE' },
    cycles: [0, 299, 300, 1500, 1799].map(n => ({ startedAt: t(n), status: 'PASS' })),
    sessionFinalizations: Array.from({ length: 5 }, () => ({ status: 'PASS', network: { dropped: 0, unfinished: 0 } })),
    actionRecords: [{ startedAt: t(300), status: 'PASS', elapsedMs: 10 }],
    network: { status: 'COMPLETE', outcomes: { '5xx': 0, failed: 0 },
      records: [{ startedAt: t(1799), outcome: '2xx', elapsedMs: 50 }] } }
  const monitoring = { status: 'COMPLETE', serverTiming: { status: 'COMPLETE', metrics: {} },
    metrics: { uptime: { points: [{ at: t(0), phase: 'active', value: 100 }, { at: t(300), phase: 'active', value: 400 }] },
      up: { points: [{ at: t(0), phase: 'active', value: 1 }, { at: t(300), phase: 'active', value: 1 }] } } }
  const evidence = stabilityEvidence(plan, report, monitoring)
  assert.equal(evidence.status, 'COMPLETE')
  assert.equal(evidence.buckets.length, 6)
  assert.deepEqual(evidence.buckets.map(b => b.cycles.started), [2, 1, 0, 0, 0, 2])
  assert.equal(evidence.buckets[5].elapsedSeconds, 310)
  assert.equal(evidence.buckets[1].actions.latencyMs.p95, 10)
  assert.equal(evidence.buckets[5].http.latencyMs.p95, 50)
  assert.equal(evidence.buckets[2].metrics.rss.mean, null)
  monitoring.metrics.uptime.points[1].value = 1
  assert.equal(stabilityEvidence(plan, report, monitoring).checks.processContinuous, false)
  assert.equal(stabilityEvidence(plan, report, monitoring).status, 'PARTIAL')
})
