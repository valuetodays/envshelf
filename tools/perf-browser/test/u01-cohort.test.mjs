import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { runU01MeasuredCohort } from '../src/usage-measured-cohort.mjs'
import { compileU01Manifest } from '../src/u01-manifest.mjs'

const example = JSON.parse(readFileSync(new URL('../usage-u01.example.json', import.meta.url)))
const pass = () => ({ status: 'PASS' })

// Shared virtual clock: concurrent sleeps advance to the earliest pending
// deadline, not the sum of five browser delays. No real duration claim.
function virtualClock() {
  let time = 0
  let scheduled = false
  const pending = []
  function tick() {
    scheduled = false
    const next = Math.min(...pending.map(item => item.until))
    time = Math.max(time, next)
    const due = pending.filter(item => item.until <= time)
    for (const item of due) {
      pending.splice(pending.indexOf(item), 1)
      item.resolve()
    }
    if (pending.length) {
      scheduled = true
      setImmediate(tick)
    }
  }
  return {
    now: () => time,
    utc: () => new Date(time).toISOString(),
    sleep: ms => new Promise(resolve => {
      pending.push({ until: time + ms, resolve })
      if (!scheduled) {
        scheduled = true
        setImmediate(tick)
      }
    }),
  }
}

function fixture(worker, size, claim) {
  const base = worker * 1000
  const projects = Array.from({ length: 2 }, (_, i) => ({ id: base + i + 1 }))
  const environments = Array.from({ length: 4 }, (_, i) => ({ id: base + i + 1, folderId: projects[Math.floor(i / 2)].id }))
  const variables = Array.from({ length: size * 4 }, (_, i) => ({ id: base + i + 1, collectionId: environments[Math.floor(i / size)].id }))
  for (const [kind, items] of Object.entries({ projects, environments, variables })) {
    for (const item of items) {
      claim(kind, item.id)
    }
  }
  return { projects, environments, variables }
}

async function run(input, { latency = () => 2050, duplicate = false } = {}) {
  const c = virtualClock()
  const trace = []
  const config = compileU01Manifest(input).plan.config
  const result = await runU01MeasuredCohort(input, async (worker, { claim, join }) => {
    const snapshot = fixture(worker, config.variablesPerEnvironment, claim)
    let previousTemporary
    await join(snapshot, {
      verify: () => snapshot,
      start: () => { trace.push('start:' + worker) },
      finish: () => { trace.push('finish:' + worker) },
      execute: async task => {
        const count = task.family === 'variable_write' ? 1 : task.family === 'import' ? 2 : 0
        for (let i = 0; i < count; i += 1) {
          const id = 100000 + worker * 10000 + task.index * 2 + i
          if (duplicate && worker === 1 && task.block === 2 && previousTemporary) {
            claim('variables', previousTemporary)
          }
          claim('variables', id)
          previousTemporary = id
        }
        await c.sleep(latency(task))
        return { status: 'PASS', snapshot }
      },
      cleanup: () => { trace.push('cleanup:' + worker); return pass() },
    })
    trace.push('closed:' + worker)
    return pass()
  }, c)
  return { result, trace }
}

for (const [profile, workers, size] of [['U01-A', 1, 10], ['U01-D', 5, 100]]) {
  test(profile + ' completes three exact blocks with shared virtual measure and ordered cleanup', { timeout: 5000 }, async () => {
    const input = { ...example, profile }
    const { result, trace } = await run(input)
    assert.equal(result.status, 'PASS')
    assert.equal(result.reason, 'COMPLETE')
    assert.equal(result.measurement.source, 'CALLBACK_ONLY')
    assert.equal(result.measurement.elapsedMs, 615000)
    assert.equal(result.measurement.durationStatus, 'IN_RANGE')
    assert.equal(result.performanceAcceptance, 'NOT_ESTABLISHED')
    assert.equal(result.targetAuthorization, 'NOT_GRANTED')
    assert.equal(result.schedule.measureLimitMs, 900000)
    assert.equal(result.schedule.summary.passed, workers * 300)
    assert.equal(result.schedule.peakInFlight, workers)
    assert.equal(result.blocks.length, workers * 3)
    assert.ok(result.blocks.every(b => b.planned === 100 && b.settled === 100 && b.passed === 100 && b.status === 'COMPLETE'))
    assert.deepEqual(result.claimed, { projects: workers * 2, environments: workers * 4, variables: workers * (4 * size + 60) })
    assert.equal(result.ownershipComplete, true)
    assert.ok(result.workers.every(w => w.cleaned && w.status === 'PASS'))
    assert.ok(trace.findIndex(t => t.startsWith('cleanup:')) > trace.findLastIndex(t => t.startsWith('finish:')))
    assert.deepEqual(trace.filter(t => t.startsWith('cleanup:')), Array.from({ length: workers }, (_, i) => 'cleanup:' + (i + 1)))
  })
}

test('a full block outside ten to fifteen minutes is not a duration pass; safe cleanup retained', { timeout: 5000 }, async () => {
  for (const latency of [() => 1000, task => task.index === 100 ? 900001 : 1000]) {
    const { result } = await run({ ...example, profile: 'U01-A', blocksPerWorker: 1 }, { latency })
    assert.equal(result.schedule.status, 'PASS')
    assert.equal(result.status, 'FAIL')
    assert.equal(result.reason, 'DURATION_OUT_OF_RANGE')
    assert.equal(result.measurement.durationStatus, 'OUT_OF_RANGE')
    assert.equal(result.blocks[0].status, 'COMPLETE')
    assert.equal(result.workers[0].cleaned, true)
  }
})

test('finite cutoff drains work and preserves incomplete block evidence without acceptance', { timeout: 5000 }, async () => {
  const { result } = await run({ ...example, profile: 'U01-A', targetMeasureMs: 600000, measureLimitMs: 600000 },
    { latency: () => 4000 })
  assert.equal(result.status, 'FAIL')
  assert.equal(result.reason, 'MEASURE_LIMIT')
  assert.ok(result.schedule.summary.passed > 100 && result.schedule.summary.passed < 300)
  assert.equal(result.blocks[0].status, 'COMPLETE')
  assert.ok(result.blocks.slice(1).some(b => b.status === 'INCOMPLETE'))
  assert.equal(result.ownershipComplete, false)
  assert.equal(result.workers[0].cleaned, true)
})

test('temporary ID reuse across blocks fails closed and does not speculate on cleanup', { timeout: 5000 }, async () => {
  const { result, trace } = await run({ ...example, profile: 'U01-A' }, { duplicate: true })
  assert.equal(result.status, 'FAIL')
  assert.equal(result.reason, 'ACTION_FAILED')
  assert.equal(result.blocks[0].status, 'COMPLETE')
  assert.equal(result.blocks[1].status, 'INCOMPLETE')
  assert.equal(result.schedule.recoveryRequired, true)
  assert.ok(!trace.some(t => t.startsWith('cleanup:')))
})

test('invalid manifest never invokes a callback', async () => {
  let calls = 0
  await assert.rejects(() => runU01MeasuredCohort({ ...example, workers: 5 }, () => {
    calls += 1
    return pass()
  }), { code: 'INVALID_U01_MANIFEST' })
  assert.equal(calls, 0)
})


test('U01-C 2050ms cadence guarantees the measured lower bound without artificial padding', { timeout: 5000 }, async () => {
  const input = { ...example, profile: 'U01-C', blocksPerWorker: 3, seed: 42, paceMs: 2050,
    warmupMs: 1000, cooldownMs: 1000, targetMeasureMs: 600000, measureLimitMs: 900000 }
  const { result } = await run(input, { latency: () => 1 })
  assert.equal(result.status, 'PASS')
  assert.equal(result.measurement.elapsedMs, 612951)
  assert.equal(result.schedule.summary.passed, 1500)
  assert.equal(result.blocks.length, 15)
  assert.equal(result.schedule.peakInFlight, 5)
  assert.equal(result.schedule.measureLimitMs, 900000)
})
