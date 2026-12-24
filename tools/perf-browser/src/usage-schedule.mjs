import { performance } from 'node:perf_hooks'
import { setTimeout as delay } from 'node:timers/promises'
import { ProbeError } from './config.mjs'
import { actionStats } from './report.mjs'
import { compileUsagePlan, USAGE_WEIGHTS } from './usage-plan.mjs'

// Callback-only phase core. No browser, CLI, target, network or ownership
// implementation here. Callers must provide bounded, verified operations.
// Cancellation/deadline stops admission, never interrupts admitted work.
export async function scheduleUsage(input, { prepare, execute, cleanup }, {
  measureLimitMs, signal, now = () => performance.now(), sleep = delay,
  utc = () => new Date().toISOString(), onMeasureStart = () => {}, onMeasureEnd = () => {},
} = {}) {
  const plan = compileUsagePlan(input)
  if (!Number.isInteger(measureLimitMs) || measureLimitMs < 1000 || measureLimitMs > 900000 ||
      [prepare, execute, cleanup, now, sleep, utc, onMeasureStart, onMeasureEnd].some(value => typeof value !== 'function')) {
    throw new ProbeError('INVALID_USAGE_SCHEDULE')
  }
  const phases = []
  const actions = []
  const preparation = []
  const cleaning = []
  let reason = null
  let inFlight = 0
  let peakInFlight = 0
  let deadlineReached = false

  function cancelled() {
    if (signal?.aborted && reason === null) {
      reason = 'CANCELLED'
    }
    return reason !== null
  }

  async function phase(name, work) {
    const startedAt = utc()
    const began = now()
    try {
      if (name === 'measure') {
        try {
          await onMeasureStart()
        } catch {
          reason = reason ?? 'MEASUREMENT_FAILED'
          return
        }
      }
      await work()
    } finally {
      if (name === 'measure') {
        try {
          await onMeasureEnd()
        } catch {
          reason = reason ?? 'MEASUREMENT_FAILED'
        }
      }
      phases.push({ name, startedAt, endedAt: utc(), elapsedMs: Math.round(now() - began) })
    }
  }

  async function waitUntil(target, stop = cancelled) {
    while (!stop() && now() < target) {
      try {
        await sleep(Math.ceil(target - now()), undefined, { signal })
      } catch {
        if (!signal?.aborted) {
          reason = reason ?? 'SCHEDULER_FAILED'
          return
        }
      }
    }
  }

  // Only explicit PASS is accepted; never retain callback returns or errors.
  async function verified(fn, arg) {
    try {
      return (await fn(arg))?.status === 'PASS' ? 'PASS' : 'FAIL'
    } catch {
      return 'FAIL'
    }
  }

  if (!cancelled()) {
    await phase('prepare', async () => {
      await Promise.all(plan.workers.map(async ({ worker }) => {
        const status = await verified(prepare, { worker })
        preparation.push({ worker, status })
        if (status !== 'PASS') {
          reason = reason ?? 'PREPARE_FAILED'
        }
      }))
    })
  }
  if (!cancelled()) {
    await phase('warmup', () => waitUntil(now() + plan.config.warmupMs))
  }

  if (!cancelled()) {
    await phase('measure', async () => {
      const deadline = now() + measureLimitMs
      function admissionClosed() {
        if (cancelled()) {
          return true
        }
        if (now() >= deadline) {
          deadlineReached = true
          return true
        }
        return false
      }

      async function runWorker({ worker, actions: tasks }) {
        let earliest = now()
        for (const task of tasks) {
          await waitUntil(Math.min(earliest, deadline), admissionClosed)
          if (admissionClosed()) {
            return
          }
          const began = now()
          const startedAt = utc()
          const identity = { worker, ...task }
          // Admission accounting is synchronous before yielding.
          inFlight += 1
          peakInFlight = Math.max(peakInFlight, inFlight)
          const status = await verified(execute, { ...identity })
          inFlight -= 1
          actions.push({ ...identity, startedAt, endedAt: utc(), status, elapsedMs: Math.round(now() - began) })
          if (status !== 'PASS') {
            reason = reason ?? 'ACTION_FAILED'
            return
          }
          earliest = began + plan.config.paceMs
        }
      }
      // All admitted tasks settle before the measurement window closes.
      await Promise.all(plan.workers.map(runWorker))
    })
  }
  // A finite cutoff is not success for an incomplete requested action mix,
  // but unlike ambiguity it can safely proceed to cooldown and cleanup.
  if (!cancelled()) {
    await phase('cooldown', () => waitUntil(now() + plan.config.cooldownMs))
  }
  if (!cancelled()) {
    await phase('cleanup', async () => {
      // No new cleanup admissions after an ambiguous cleanup failure.
      for (const { worker } of plan.workers) {
        if (cancelled()) {
          break
        }
        const status = await verified(cleanup, { worker })
        cleaning.push({ worker, status })
        if (status !== 'PASS') {
          reason = reason ?? 'CLEANUP_FAILED'
        }
      }
    })
  }
  cancelled()
  const cleaned = cleaning.filter(item => item.status === 'PASS').length
  const recoveryRequired = preparation.length > cleaned
  const complete = actions.length === plan.totalPlannedActions
  reason = reason ?? (complete ? 'PLAN_COMPLETE' : deadlineReached ? 'MEASURE_LIMIT' : 'INCOMPLETE_PLAN')
  return {
    kind: 'usage-schedule', status: reason === 'PLAN_COMPLETE' && !recoveryRequired ? 'PASS' : 'FAIL',
    reason, recoveryRequired, measureLimitMs, plannedActions: plan.totalPlannedActions,
    phases, preparation, cleaning, peakInFlight, actions,
    summary: actionStats(actions),
    families: Object.fromEntries(Object.keys(USAGE_WEIGHTS).map(family =>
      [family, actionStats(actions.filter(item => item.family === family))])),
  }
}
