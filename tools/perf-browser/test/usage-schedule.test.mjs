import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scheduleUsage } from '../src/usage-schedule.mjs'
import { USAGE_WEIGHTS } from '../src/usage-plan.mjs'

const input = {
  version: 1, workers: 1, variablesPerEnvironment: 10, blocksPerWorker: 1,
  seed: 42, paceMs: 250, warmupMs: 500, cooldownMs: 1000,
}
const pass = () => ({ status: 'PASS' })
const callbacks = { prepare: pass, execute: pass, cleanup: pass }

function clock() {
  let time = 0
  return {
    now: () => time,
    utc: () => new Date(time).toISOString(),
    advance: ms => { time += ms },
    sleep: async ms => { time += ms },
  }
}

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

test('measurement contains only paced logical tasks, with exact mix and phase separation', async () => {
  const c = clock()
  const lifecycle = []
  const result = await scheduleUsage(input, {
    prepare: () => { lifecycle.push('prepare'); c.advance(1200); return pass() },
    execute: () => { lifecycle.push('action'); c.advance(30); return pass() },
    cleanup: () => { lifecycle.push('cleanup'); c.advance(800); return pass() },
  }, { ...c, measureLimitMs: 60000 })
  assert.equal(result.status, 'PASS')
  assert.equal(result.reason, 'PLAN_COMPLETE')
  assert.equal(result.recoveryRequired, false)
  assert.deepEqual(result.phases.map(p => [p.name, p.elapsedMs]), [
    ['prepare', 1200], ['warmup', 500], ['measure', 24780], ['cooldown', 1000], ['cleanup', 800],
  ])
  assert.equal(lifecycle[0], 'prepare')
  assert.equal(lifecycle.at(-1), 'cleanup')
  assert.equal(result.summary.total, 100)
  assert.equal(result.summary.latencyMs.p95, 30)
  assert.equal(result.peakInFlight, 1)
  for (const [family, count] of Object.entries(USAGE_WEIGHTS)) {
    assert.equal(result.families[family].passed, count)
  }
  for (let i = 1; i < result.actions.length; i += 1) {
    assert.ok(Date.parse(result.actions[i].startedAt) - Date.parse(result.actions[i - 1].startedAt) >= 250)
  }
})

test('all workers must be ready; fail closed and drain pending actions before returning', async () => {
  const c = clock()
  const ready = deferred()
  const admitted = deferred()
  const finish = deferred()
  const firstFailure = deferred()
  const seen = []
  let cleaned = false
  const run = scheduleUsage({ ...input, workers: 5, warmupMs: 0, cooldownMs: 0 }, {
    prepare: async ({ worker }) => {
      if (worker === 5) {
        await ready.promise
      }
      return pass()
    },
    execute: async ({ worker, index }) => {
      seen.push([worker, index])
      if (seen.length === 5) {
        admitted.resolve()
      }
      if (worker === 1) {
        await firstFailure.promise
        throw new Error('sensitive response')
      }
      await finish.promise
      return pass()
    },
    cleanup: () => { cleaned = true; return pass() },
  }, { ...c, measureLimitMs: 60000 })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(seen, [])
  ready.resolve()
  await admitted.promise
  firstFailure.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(cleaned, false)
  assert.equal(seen.length, 5)
  finish.resolve()
  const result = await run
  assert.equal(result.reason, 'ACTION_FAILED')
  assert.equal(result.recoveryRequired, true)
  assert.equal(result.peakInFlight, 5)
  assert.equal(result.summary.total, 5)
  assert.equal(result.summary.failed, 1)
  assert.deepEqual(result.phases.map(p => p.name), ['prepare', 'warmup', 'measure'])
  assert.ok(!JSON.stringify(result).includes('sensitive response'))
  assert.equal(cleaned, false)
})

test('failed preparation prevents any business or speculative cleanup operation', async () => {
  const c = clock()
  let other = 0
  const result = await scheduleUsage({ ...input, workers: 5 }, {
    prepare: ({ worker }) => worker === 2 ? null : pass(),
    execute: () => { other += 1; return pass() },
    cleanup: () => { other += 1; return pass() },
  }, { ...c, measureLimitMs: 60000 })
  assert.equal(other, 0)
  assert.equal(result.preparation.length, 5)
  assert.equal(result.reason, 'PREPARE_FAILED')
  assert.equal(result.recoveryRequired, true)
  assert.equal(result.summary.total, 0)
})

test('finite admission cutoff drains admitted work then cleans but incomplete mix is not PASS', async () => {
  const c = clock()
  const result = await scheduleUsage({ ...input, warmupMs: 0 }, {
    ...callbacks, execute: () => { c.advance(400); return pass() },
  }, { ...c, measureLimitMs: 1000 })
  assert.equal(result.reason, 'MEASURE_LIMIT')
  assert.equal(result.status, 'FAIL')
  assert.equal(result.recoveryRequired, false)
  assert.equal(result.summary.total, 3)
  assert.equal(result.phases.find(p => p.name === 'measure').elapsedMs, 1200)
  assert.equal(result.cleaning.length, 1)
})

test('pre-cancellation avoids callbacks; mid-action cancellation drains without more mutations', async () => {
  const c = clock()
  const ctrl = new AbortController()
  let calls = 0
  ctrl.abort()
  const count = () => { calls += 1; return pass() }
  const options = { ...c, measureLimitMs: 60000, signal: ctrl.signal }
  const result = await scheduleUsage(input, { prepare: count, execute: count, cleanup: count }, options)
  assert.equal(calls, 0)
  assert.equal(result.reason, 'CANCELLED')
  assert.equal(result.recoveryRequired, false)
  const mid = new AbortController()
  const active = await scheduleUsage(input, {
    prepare: count,
    execute: () => { calls += 1; mid.abort(); c.advance(100); return pass() },
    cleanup: count,
  }, { ...options, signal: mid.signal })
  assert.equal(calls, 2)
  assert.equal(active.reason, 'CANCELLED')
  assert.equal(active.recoveryRequired, true)
  assert.equal(active.summary.passed, 1)
})

test('early timer wakes cannot admit before pace or cutoff', async () => {
  const c = clock()
  const result = await scheduleUsage({ ...input, warmupMs: 0, cooldownMs: 0 }, callbacks, {
    ...c, measureLimitMs: 1000,
    sleep: async ms => c.advance(Math.max(1, Math.floor(ms / 2))),
  })
  assert.deepEqual(result.actions.map(action => Date.parse(action.startedAt)), [0, 250, 500, 750])
  assert.equal(result.reason, 'MEASURE_LIMIT')
})

test('cleanup failure is not a passing schedule or a second cleanup attempt', async () => {
  const c = clock()
  const result = await scheduleUsage(input, {
    ...callbacks, cleanup: () => null,
  }, { ...c, measureLimitMs: 60000 })
  assert.equal(result.summary.passed, 100)
  assert.equal(result.cleaning.length, 1)
  assert.equal(result.reason, 'CLEANUP_FAILED')
  assert.equal(result.recoveryRequired, true)
  assert.equal(result.status, 'FAIL')
})

test('invalid schedule limits and callbacks are rejected before preparation', async () => {
  let calls = 0
  const adapters = { ...callbacks, prepare: () => { calls += 1; return pass() } }
  for (const measureLimitMs of [undefined, 0, 999, 900001, 1000.5]) {
    await assert.rejects(scheduleUsage(input, adapters, { measureLimitMs }), { code: 'INVALID_USAGE_SCHEDULE' })
  }
  await assert.rejects(scheduleUsage(input, { ...adapters, execute: null }, { measureLimitMs: 1000 }),
    { code: 'INVALID_USAGE_SCHEDULE' })
  assert.equal(calls, 0)
})

test('five workers complete exact independent schedules without clipboard or overlapping per worker', async () => {
  const c = clock()
  const active = new Set()
  const result = await scheduleUsage({ ...input, workers: 5, warmupMs: 0, cooldownMs: 0 }, {
    ...callbacks,
    execute: async ({ worker, variant }) => {
      assert.ok(!active.has(worker))
      assert.ok(!variant.startsWith('copy'))
      active.add(worker)
      await Promise.resolve()
      active.delete(worker)
      return pass()
    },
  }, { ...c, measureLimitMs: 900000 })
  assert.equal(result.status, 'PASS')
  assert.equal(result.summary.total, 500)
  assert.equal(result.peakInFlight, 5)
  assert.equal(result.cleaning.length, 5)
  for (let worker = 1; worker <= 5; worker += 1) {
    const own = result.actions.filter(action => action.worker === worker)
    assert.deepEqual(own.map(action => action.index), Array.from({ length: 100 }, (_, i) => i + 1))
    for (const [family, count] of Object.entries(USAGE_WEIGHTS)) {
      assert.equal(own.filter(action => action.family === family).length, count)
    }
  }
})

test('scheduler sleep failure is bounded, redacted and never permits another action', async () => {
  const c = clock()
  const result = await scheduleUsage({ ...input, warmupMs: 0 }, callbacks, {
    ...c, measureLimitMs: 60000, sleep: async () => { throw new Error('private data') },
  })
  assert.equal(result.summary.total, 1)
  assert.equal(result.reason, 'SCHEDULER_FAILED')
  assert.equal(result.recoveryRequired, true)
  assert.ok(!JSON.stringify(result).includes('private data'))
})

test('measurement hooks bracket every admitted task, including the failure drain', async () => {
  const c = clock()
  const order = []
  const admitted = deferred()
  const drain = deferred()
  const resultPromise = scheduleUsage({ ...input, workers: 5, warmupMs: 0 }, {
    prepare: pass,
    execute: async ({ worker }) => {
      order.push('task-' + worker)
      if (order.filter(item => item.startsWith('task-')).length === 5) {
        admitted.resolve()
      }
      await drain.promise
      return worker === 1 ? null : pass()
    },
    cleanup: () => { order.push('cleanup'); return pass() },
  }, { ...c, measureLimitMs: 60000,
    onMeasureStart: () => order.push('start'), onMeasureEnd: () => order.push('end') })
  await admitted.promise
  assert.equal(order[0], 'start')
  assert.equal(order.length, 6)
  drain.resolve()
  const result = await resultPromise
  assert.equal(result.reason, 'ACTION_FAILED')
  assert.equal(result.actions.length, 5)
  assert.equal(order.at(-1), 'end')
  assert.ok(!order.includes('cleanup'))
})

test('measurement hooks are absent on failed preparation and errors stop admission safely', async () => {
  const c = clock()
  const seen = []
  const hooks = { onMeasureStart: () => { seen.push('start'); throw new Error('private marker') },
    onMeasureEnd: () => seen.push('end') }
  const missing = await scheduleUsage(input, { ...callbacks, prepare: () => null },
    { ...c, measureLimitMs: 60000, ...hooks })
  assert.equal(missing.reason, 'PREPARE_FAILED')
  assert.deepEqual(seen, [])
  const failed = await scheduleUsage(input, callbacks, { ...c, measureLimitMs: 60000, ...hooks })
  assert.equal(failed.reason, 'MEASUREMENT_FAILED')
  assert.equal(failed.recoveryRequired, true)
  assert.equal(failed.actions.length, 0)
  assert.deepEqual(seen, ['start', 'end'])
  assert.ok(!JSON.stringify(failed).includes('private marker'))
  const endFailed = await scheduleUsage(input, callbacks, { ...c, measureLimitMs: 60000,
    onMeasureEnd: () => { throw new Error('private marker') } })
  assert.equal(endFailed.reason, 'MEASUREMENT_FAILED')
  assert.equal(endFailed.actions.length, 100)
  assert.equal(endFailed.cleaning.length, 0)
})
