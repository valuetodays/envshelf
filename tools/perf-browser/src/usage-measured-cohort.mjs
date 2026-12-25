import { ProbeError } from './config.mjs'
import { scheduleUsage } from './usage-schedule.mjs'
import { createUsageCohortClaims } from './usage-cohort-claims.mjs'

// Fixed correctness profile. This internal coordinator has no browser launch,
// account setup, CLI or remote target; callers supply bounded verified work.
const smallInput = Object.freeze({ version: 1, workers: 5, variablesPerEnvironment: 10, blocksPerWorker: 1,
  seed: 42, paceMs: 250, warmupMs: 1000, cooldownMs: 1000 })

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

export async function runUsageMeasuredCohort(runWorker, clock = {}) {
  return coordinate(smallInput, runWorker, clock)
}

export async function runLargeUsageMeasuredCohort(runWorker, clock = {}) {
  return coordinate({ ...smallInput, variablesPerEnvironment: 100 }, runWorker, clock)
}

async function coordinate(input, runWorker, clock) {
  const claims = createUsageCohortClaims(input.variablesPerEnvironment)
  const allReady = deferred()
  const slots = Array.from({ length: 5 }, (_, index) => ({
    worker: index + 1, arrived: deferred(), prepared: deferred(), cleanup: deferred(), finished: deferred(),
    ready: false, verified: false, cleaned: false, status: 'NOT_STARTED', controls: null, windowAttempted: false,
  }))
  const pending = []
  let failed = false

  // Do not release cleanup waiters here. A measured failure must first drain
  // all admitted tasks and close every attempted measurement window.
  function abort() {
    failed = true
    allReady.resolve(false)
    for (const slot of slots) {
      slot.prepared.resolve(false)
    }
  }

  function check(condition) {
    if (failed || !condition) {
      abort()
      throw new ProbeError('USAGE_COHORT_MEASURE_FAILED')
    }
  }

  async function launch() {
    for (const slot of slots) {
      if (failed) {
        break
      }
      slot.status = 'FAIL'
      const operation = (async () => {
        try {
          const result = await runWorker(slot.worker, {
            claim(kind, id) {
              check(true)
              try {
                claims.claim(slot.worker, kind, id)
              } catch (error) {
                abort()
                throw error
              }
            },
            async join(snapshot, controls) {
              check(!slot.ready && controls && ['verify', 'execute', 'start', 'finish', 'cleanup']
                .every(key => typeof controls[key] === 'function'))
              claims.seal(slot.worker, snapshot)
              slot.controls = controls
              slot.ready = true
              slot.arrived.resolve()
              if (slots.every(item => item.ready)) {
                allReady.resolve(true)
              }
              check(await allReady.promise)
              claims.verifyBaseline(slot.worker, await controls.verify())
              check(true)
              slot.verified = true
              slot.prepared.resolve(true)
              // During measurement this worker is parked; only the shared
              // scheduler may call its execute callback, one at a time.
              check(await slot.cleanup.promise)
              check((await controls.cleanup())?.status === 'PASS')
              slot.cleaned = true
            },
          })
          check(result?.status === 'PASS' && slot.cleaned)
          slot.status = 'PASS'
        } catch {
          abort()
        } finally {
          slot.arrived.resolve()
          slot.finished.resolve(slot.status === 'PASS')
        }
      })()
      pending.push(operation)
      await slot.arrived.promise
    }
  }

  const launching = launch()
  let schedule
  try {
    schedule = await scheduleUsage(input, {
      prepare: async ({ worker }) => ({
        status: await slots[worker - 1].prepared.promise && !failed ? 'PASS' : 'FAIL',
      }),
      execute: async task => {
        const slot = slots[task.worker - 1]
        try {
          check(slot.verified)
          claims.beginTask(task)
          const result = await slot.controls.execute(task)
          check(result?.status === 'PASS')
          claims.endTask(task.worker, result.snapshot)
          return { status: 'PASS' }
        } catch {
          abort()
          return { status: 'FAIL' }
        } finally {
          claims.cancelTask(task.worker)
        }
      },
      cleanup: async ({ worker }) => {
        check(true)
        const slot = slots[worker - 1]
        slot.cleanup.resolve(true)
        return { status: await slot.finished.promise && !failed ? 'PASS' : 'FAIL' }
      },
    }, {
      now: clock.now, sleep: clock.sleep, utc: clock.utc,
      measureLimitMs: 360000,
      // All windows are opened before the first admission. Finish every
      // attempted window even if a start or finish callback fails.
      onMeasureStart: async () => {
        check(slots.every(slot => slot.verified))
        const results = await Promise.allSettled(slots.map(async slot => {
          slot.windowAttempted = true
          await slot.controls.start()
        }))
        check(results.every(result => result.status === 'fulfilled'))
      },
      onMeasureEnd: async () => {
        const results = await Promise.allSettled(slots.filter(slot => slot.windowAttempted)
          .map(async slot => slot.controls.finish()))
        check(results.every(result => result.status === 'fulfilled'))
      },
    })
  } catch {
    abort()
  } finally {
    // scheduleUsage has drained admitted callbacks and completed its end hook.
    // Any worker still parked must leave with recovery evidence, not cleanup.
    if (schedule?.status !== 'PASS') {
      abort()
    }
    for (const slot of slots) {
      slot.cleanup.resolve(false)
    }
    await launching
    await Promise.all(pending)
  }

  return {
    status: !failed && schedule?.status === 'PASS' && slots.every(slot => slot.status === 'PASS') ? 'PASS' : 'FAIL',
    schedule: schedule ?? null,
    workers: slots.map(({ worker, ready, verified, cleaned, status }) => ({ worker, ready, verified, cleaned, status })),
    claimed: claims.counts(),
  }
}
