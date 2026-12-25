import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scheduleUsage } from '../src/usage-schedule.mjs'
import { USAGE_WEIGHTS } from '../src/usage-plan.mjs'
import { runUsageMeasuredCohort, runLargeUsageMeasuredCohort } from '../src/usage-measured-cohort.mjs'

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

function measuredSnapshot(worker, claim, size = 10) {
  const base = worker * (size === 10 ? 100 : 1000)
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

function measuredTask(task, claim, snapshot) {
  const count = task.family === 'variable_write' ? 1 : task.family === 'import' ? 2 : 0
  for (let i = 0; i < count; i += 1) {
    claim('variables', 10000 + task.worker * 1000 + task.index * 2 + i)
  }
  return { status: 'PASS', snapshot }
}

test('measured cohort completes 500 tasks, exact transient claims and common window before ordered cleanup', { timeout: 5000 }, async () => {
  const trace = []
  const c = clock()
  const active = new Set()
  const result = await runUsageMeasuredCohort(async (worker, { claim, join }) => {
    const snapshot = measuredSnapshot(worker, claim)
    trace.push('ready:' + worker)
    await join(snapshot, {
      verify: () => { trace.push('verify:' + worker); return snapshot },
      start: () => { trace.push('start:' + worker) },
      finish: () => { trace.push('finish:' + worker) },
      execute: async task => {
        assert.ok(!active.has(worker))
        assert.equal(task.worker, worker)
        assert.ok(!task.variant.startsWith('copy'))
        active.add(worker)
        trace.push('task:' + worker)
        await Promise.resolve()
        active.delete(worker)
        return measuredTask(task, claim, snapshot)
      },
      cleanup: () => { trace.push('cleanup:' + worker); return pass() },
    })
    trace.push('closed:' + worker)
    return pass()
  }, c)
  assert.equal(result.status, 'PASS')
  assert.equal(result.schedule.peakInFlight, 5)
  assert.equal(result.schedule.summary.passed, 500)
  assert.deepEqual(result.claimed, { projects: 10, environments: 20, variables: 300 })
  assert.ok(result.workers.every(worker => worker.ready && worker.verified && worker.cleaned && worker.status === 'PASS'))
  assert.deepEqual(trace.slice(0, 5), ['ready:1', 'ready:2', 'ready:3', 'ready:4', 'ready:5'])
  assert.equal(trace.findIndex(item => item.startsWith('task:')), 15)
  assert.deepEqual(trace.slice(5, 10).sort(), ['verify:1', 'verify:2', 'verify:3', 'verify:4', 'verify:5'])
  assert.deepEqual(trace.slice(10, 15).sort(), ['start:1', 'start:2', 'start:3', 'start:4', 'start:5'])
  assert.deepEqual(trace.slice(-15, -10).sort(), ['finish:1', 'finish:2', 'finish:3', 'finish:4', 'finish:5'])
  assert.deepEqual(trace.slice(-10), ['cleanup:1', 'closed:1', 'cleanup:2', 'closed:2',
    'cleanup:3', 'closed:3', 'cleanup:4', 'closed:4', 'cleanup:5', 'closed:5'])
  for (let worker = 1; worker <= 5; worker += 1) {
    const tasks = result.schedule.actions.filter(item => item.worker === worker)
    assert.deepEqual(tasks.map(item => item.index), Array.from({ length: 100 }, (_, i) => i + 1))
    for (const [family, count] of Object.entries(USAGE_WEIGHTS)) {
      assert.equal(tasks.filter(item => item.family === family && item.status === 'PASS').length, count)
    }
  }
})

test('measured cohort aborts before any measurement if a worker is not ready', { timeout: 2000 }, async () => {
  const started = []
  const closed = []
  const result = await runUsageMeasuredCohort(async (worker, { claim, join }) => {
    started.push(worker)
    try {
      if (worker === 3) {
        throw new Error('private synthetic detail')
      }
      const snapshot = measuredSnapshot(worker, claim)
      await join(snapshot, { verify: () => snapshot, start: () => assert.fail('start'),
        execute: () => assert.fail('execute'), finish: () => assert.fail('finish'), cleanup: () => assert.fail('cleanup') })
      return pass()
    } finally {
      closed.push(worker)
    }
  }, clock())
  assert.equal(result.status, 'FAIL')
  assert.deepEqual(started, [1, 2, 3])
  assert.deepEqual(closed.sort(), [1, 2, 3])
  assert.equal(result.schedule.summary.total, 0)
  assert.ok(!JSON.stringify(result).includes('private synthetic detail'))
})

test('measured cohort drains admitted actions and closes all windows before releasing workers on failure', { timeout: 2000 }, async () => {
  const admitted = deferred()
  const failure = deferred()
  const drain = deferred()
  const trace = []
  let count = 0
  const run = runUsageMeasuredCohort(async (worker, { claim, join }) => {
    const snapshot = measuredSnapshot(worker, claim)
    try {
      await join(snapshot, { verify: () => snapshot, start: () => {},
        execute: async task => {
          count += 1
          trace.push('admit:' + worker)
          if (count === 5) {
            admitted.resolve()
          }
          if (worker === 1) {
            await failure.promise
            throw new Error('private synthetic detail')
          }
          await drain.promise
          trace.push('settled:' + worker)
          return measuredTask(task, claim, snapshot)
        },
        finish: () => trace.push('finish:' + worker), cleanup: () => assert.fail('unsafe cleanup'),
      })
      return pass()
    } finally {
      trace.push('closed:' + worker)
    }
  }, clock())
  await admitted.promise
  failure.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(count, 5)
  assert.ok(!trace.some(item => item.startsWith('finish:') || item.startsWith('closed:')))
  drain.resolve()
  const result = await run
  assert.equal(result.status, 'FAIL')
  assert.equal(result.schedule.summary.total, 5)
  assert.ok(result.schedule.recoveryRequired)
  assert.equal(trace.filter(item => item.startsWith('finish:')).length, 5)
  assert.equal(trace.filter(item => item.startsWith('closed:')).length, 5)
  assert.ok(trace.indexOf('finish:1') > trace.findLastIndex(item => item.startsWith('settled:')))
  assert.ok(trace.findIndex(item => item.startsWith('closed:')) > trace.findLastIndex(item => item.startsWith('finish:')))
  assert.ok(!JSON.stringify(result).includes('private synthetic detail'))
})

test('measured cohort rejects foreign/duplicate temporary claims and unrestored baseline', { timeout: 5000 }, async () => {
  for (const fault of ['foreign', 'duplicate', 'missing-temporary', 'baseline']) {
    const result = await runUsageMeasuredCohort(async (worker, { claim, join }) => {
      const snapshot = measuredSnapshot(worker, claim)
      await join(snapshot, {
        verify: () => snapshot, start: () => {}, finish: () => {},
        execute: task => {
          if (worker === 1 && task.family === 'variable_write') {
            if (fault === 'foreign') {
              claim('projects', 9999)
            }
            if (fault === 'duplicate') {
              claim('variables', 201)
            }
            if (fault === 'missing-temporary') {
              return { status: 'PASS', snapshot }
            }
            if (fault === 'baseline') {
              measuredTask(task, claim, snapshot)
              return { status: 'PASS', snapshot: { ...snapshot, variables: snapshot.variables.slice(1) } }
            }
          }
          return measuredTask(task, claim, snapshot)
        },
        cleanup: () => assert.fail('unsafe cleanup'),
      })
      return pass()
    }, clock())
    assert.equal(result.status, 'FAIL')
    assert.ok(result.schedule.recoveryRequired)
    assert.ok(result.workers.every(worker => !worker.cleaned))
  }
})

test('measured cohort finishes all attempted windows if a start fails', { timeout: 2000 }, async () => {
  const started = []
  const finished = []
  const result = await runUsageMeasuredCohort(async (worker, { claim, join }) => {
    const snapshot = measuredSnapshot(worker, claim)
    await join(snapshot, {
      verify: () => snapshot,
      start: () => {
        started.push(worker)
        if (worker === 2) {
          throw new Error('private synthetic detail')
        }
      },
      finish: () => finished.push(worker), execute: () => assert.fail('unexpected task'),
      cleanup: () => assert.fail('unsafe cleanup'),
    })
    return pass()
  }, clock())
  assert.equal(result.status, 'FAIL')
  assert.equal(result.schedule.summary.total, 0)
  assert.deepEqual(started.sort(), [1, 2, 3, 4, 5])
  assert.deepEqual(finished.sort(), [1, 2, 3, 4, 5])
  assert.ok(!JSON.stringify(result).includes('private synthetic detail'))
})

test('measured cohort stops serial cleanup on failed finalization', { timeout: 5000 }, async () => {
  const cleaned = []
  const result = await runUsageMeasuredCohort(async (worker, { claim, join }) => {
    const snapshot = measuredSnapshot(worker, claim)
    await join(snapshot, {
      verify: () => snapshot, start: () => {}, finish: () => {},
      execute: task => measuredTask(task, claim, snapshot),
      cleanup: () => { cleaned.push(worker); return pass() },
    })
    return { status: worker === 2 ? 'FAIL' : 'PASS' }
  }, clock())
  assert.equal(result.status, 'FAIL')
  assert.equal(result.schedule.summary.passed, 500)
  assert.deepEqual(cleaned, [1, 2])
  assert.ok(result.workers.slice(2).every(worker => !worker.cleaned))
})

test('measured cohort safe finite cutoff drains, finalizes and cannot report a complete mix', { timeout: 5000 }, async () => {
  const c = clock()
  let sleeps = 0
  const cleaned = []
  const result = await runUsageMeasuredCohort(async (worker, { claim, join }) => {
    const snapshot = measuredSnapshot(worker, claim)
    await join(snapshot, {
      verify: () => snapshot, start: () => {}, finish: () => {},
      execute: task => measuredTask(task, claim, snapshot),
      cleanup: () => { cleaned.push(worker); return pass() },
    })
    return pass()
  }, { ...c, sleep: async ms => {
    sleeps += 1
    c.advance(sleeps === 1 ? ms : 360001)
  } })
  assert.equal(result.status, 'FAIL')
  assert.equal(result.schedule.reason, 'MEASURE_LIMIT')
  assert.equal(result.schedule.recoveryRequired, false)
  assert.ok(result.schedule.summary.passed > 0 && result.schedule.summary.passed < 500)
  assert.deepEqual(cleaned, [1, 2, 3, 4, 5])
  assert.ok(result.workers.every(worker => worker.cleaned && worker.status === 'PASS'))
})

test('measured cohort closes every window and refuses cleanup after measurement finish failure', { timeout: 5000 }, async () => {
  const finished = []
  const result = await runUsageMeasuredCohort(async (worker, { claim, join }) => {
    const snapshot = measuredSnapshot(worker, claim)
    await join(snapshot, {
      verify: () => snapshot, start: () => {},
      finish: () => {
        finished.push(worker)
        if (worker === 2) {
          throw new Error('private synthetic detail')
        }
      },
      execute: task => measuredTask(task, claim, snapshot),
      cleanup: () => assert.fail('unsafe cleanup'),
    })
    return pass()
  }, clock())
  assert.equal(result.status, 'FAIL')
  assert.equal(result.schedule.reason, 'MEASUREMENT_FAILED')
  assert.equal(result.schedule.summary.passed, 500)
  assert.deepEqual(finished.sort(), [1, 2, 3, 4, 5])
  assert.ok(result.workers.every(worker => !worker.cleaned))
  assert.ok(!JSON.stringify(result).includes('private synthetic detail'))
})

test('large measured cohort seals 2000 initial and 100 transient exact IDs with the same bounded 500 tasks', { timeout: 5000 }, async () => {
  const result = await runLargeUsageMeasuredCohort(async (worker, { claim, join }) => {
    const snapshot = measuredSnapshot(worker, claim, 100)
    await join(snapshot, {
      verify: () => snapshot, start: () => {}, finish: () => {},
      execute: task => measuredTask(task, claim, snapshot), cleanup: pass,
    })
    return pass()
  }, clock())
  assert.equal(result.status, 'PASS')
  assert.equal(result.schedule.summary.passed, 500)
  assert.equal(result.schedule.measureLimitMs, 360000)
  assert.equal(result.schedule.peakInFlight, 5)
  assert.deepEqual(result.claimed, { projects: 10, environments: 20, variables: 2100 })
  assert.ok(result.workers.every(worker => worker.ready && worker.verified && worker.cleaned && worker.status === 'PASS'))
})

test('large measured cohort refuses small or uneven fixture and altered parent edges before cleanup', { timeout: 5000 }, async () => {
  for (const fault of ['small', 'uneven', 'parent']) {
    const result = await runLargeUsageMeasuredCohort(async (worker, { claim, join }) => {
      const snapshot = measuredSnapshot(worker, claim, fault === 'small' ? 10 : 100)
      if (fault === 'uneven') {
        snapshot.variables[0].collectionId = snapshot.environments[1].id
      }
      await join(snapshot, {
        verify: () => {
          if (fault === 'parent') {
            const changed = structuredClone(snapshot)
            const first = changed.variables[0]
            const second = changed.variables[100]
            const firstParent = first.collectionId
            first.collectionId = second.collectionId
            second.collectionId = firstParent
            return changed
          }
          return snapshot
        },
        start: () => assert.fail('unexpected measure'), finish: () => assert.fail('unexpected finish'),
        execute: () => assert.fail('unexpected task'), cleanup: () => assert.fail('unsafe cleanup'),
      })
      return pass()
    }, clock())
    assert.equal(result.status, 'FAIL')
    assert.equal(result.schedule.summary.total, 0)
    assert.ok(result.workers.every(worker => !worker.cleaned))
  }
})
