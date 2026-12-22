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
