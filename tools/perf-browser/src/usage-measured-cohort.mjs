import { ProbeError } from './config.mjs'
import { scheduleUsage } from './usage-schedule.mjs'
import { createUsageCohortClaims } from './usage-cohort-claims.mjs'
import { compileU01Manifest } from './u01-manifest.mjs'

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

async function coordinate(input, runWorker, clock, measureLimitMs = 360000) {
  const claims = createUsageCohortClaims(input.variablesPerEnvironment, {
    workers: input.workers, blocksPerWorker: input.blocksPerWorker,
  })
  const allReady = deferred()
  const slots = Array.from({ length: input.workers }, (_, index) => ({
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
      measureLimitMs,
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

// U01.01B1 callback-only core. The manifest is rebuilt from strict offline
// input, never trusted as an authorization or as a caller-supplied plan.
// No browser, target, credentials, CLI or remote execution is available here.
export async function runU01MeasuredCohort(input, runWorker, clock = {}) {
  const manifest = compileU01Manifest(input)
  if (typeof runWorker !== 'function') {
    throw new ProbeError('INVALID_U01_CALLBACK')
  }
  const result = await coordinate(manifest.plan.config, runWorker, clock, manifest.measurement.admissionLimitMs)
  const schedule = result.schedule
  const actions = schedule?.actions ?? []
  const blocks = manifest.plan.workers.flatMap(({ worker, actions: planned }) =>
    Array.from({ length: manifest.plan.config.blocksPerWorker }, (_, i) => {
      const block = i + 1
      const expected = planned.filter(task => task.block === block)
      const observed = actions.filter(task => task.worker === worker && task.block === block)
      const identities = observed.length <= expected.length && observed.every((task, index) => {
        const match = expected[index]
        return task.index === match.index && task.family === match.family && task.variant === match.variant
      })
      const passed = observed.filter(task => task.status === 'PASS').length
      return { worker, block, planned: expected.length, settled: observed.length, passed,
        status: identities && observed.length === expected.length && passed === expected.length ? 'COMPLETE' : 'INCOMPLETE' }
    }))
  const measureMs = schedule?.phases.find(phase => phase.name === 'measure')?.elapsedMs ?? null
  const range = manifest.measurement.requiredMeasuredRangeMs
  const durationStatus = measureMs === null ? 'UNAVAILABLE' :
    measureMs >= range[0] && measureMs <= range[1] ? 'IN_RANGE' : 'OUT_OF_RANGE'
  const ownershipComplete = result.claimed.projects === manifest.ownership.projects &&
    result.claimed.environments === manifest.ownership.environments &&
    result.claimed.variables === manifest.ownership.historicalVariables
  const complete = result.status === 'PASS' && ownershipComplete && blocks.every(block => block.status === 'COMPLETE')
  const status = complete && durationStatus === 'IN_RANGE' ? 'PASS' : 'FAIL'
  return {
    ...result, kind: 'u01-callback-cohort', status,
    reason: !complete ? (schedule?.reason === 'PLAN_COMPLETE' ? 'RECONCILIATION_FAILED' : schedule?.reason ?? 'COHORT_FAILED') :
      durationStatus === 'IN_RANGE' ? 'COMPLETE' : 'DURATION_OUT_OF_RANGE',
    planSha256: manifest.planSha256, manifestSha256: manifest.manifestSha256,
    measurement: { source: 'CALLBACK_ONLY', elapsedMs: measureMs, durationStatus },
    ownershipComplete, blocks, targetAuthorization: 'NOT_GRANTED', performanceAcceptance: 'NOT_ESTABLISHED',
  }
}
