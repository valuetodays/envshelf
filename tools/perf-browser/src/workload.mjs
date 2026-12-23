import { randomUUID, createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as delay } from 'node:timers/promises'
import { ProbeError } from './config.mjs'
import { assertFixture, assertDeployment } from './ownership.mjs'
import { probe, persistentProbe } from './probe.mjs'
import { reportCollector } from './report.mjs'
import { collectTargetInfo } from './target-info.mjs'
import { STAGES, scenarioPlan } from './scenario.mjs'

const ranges = Object.freeze({
  concurrency: [1, 2],
  maxCyclesPerWorker: [1, 2],
  durationMs: [1000, 120000],
  warmupMs: [0, 5000],
  cooldownMs: [0, 5000],
})

// Duration mode is opt-in. Preserve the aggregate evidence budget and
// original pilot limits and defaults.
const durationRanges = Object.freeze({ ...ranges, concurrency: [1, 10],
  maxCyclesPerWorker: [1, 240], durationMs: [1000, 3600000],
  warmupMs: [0, 300000], cooldownMs: [0, 300000],
})
const MIN_CYCLE_INTERVAL_MS = 15000
const MAX_DURATION_CYCLES = 240
const STABILITY_INTERVAL_MS = 30000
const STABILITY_DURATIONS = [1800000, 3600000, 7200000]
const stabilityRanges = Object.freeze({ ...durationRanges, concurrency: [5, 5], durationMs: [1800000, 7200000],
  warmupMs: [60000, 60000], cooldownMs: [300000, 300000] })

export function workloadPlan(options) {
  const sustained = options?.execution === 'duration'
  const stability = options?.profile === 'stability'
  const bounds = stability ? stabilityRanges : sustained ? durationRanges : ranges
  const persistent = options?.sessionMode === 'persistent'
  const keys = [...Object.keys(bounds), 'scenario', ...(sustained ? ['execution'] : []), ...(persistent ? ['sessionMode'] : []), ...(stability ? ['profile'] : [])]
  if ((persistent && !sustained) || (stability && (!sustained || !persistent))) {
    throw new ProbeError('INVALID_WORKLOAD')
  }
  if (!options || Object.getPrototypeOf(options) !== Object.prototype ||
      Object.keys(options).length !== keys.length || !keys.every(key => Object.hasOwn(options, key))) {
    throw new ProbeError('INVALID_WORKLOAD')
  }
  for (const [key, [min, max]] of Object.entries(bounds)) {
    if (!Number.isInteger(options[key]) || options[key] < min || options[key] > max) {
      throw new ProbeError('INVALID_WORKLOAD')
    }
  }
  if (options.scenario === undefined) {
    throw new ProbeError('INVALID_WORKLOAD')
  }
  const plan = scenarioPlan(options.scenario)
  if (stability && (!STABILITY_DURATIONS.includes(options.durationMs) ||
      options.maxCyclesPerWorker !== options.durationMs / STABILITY_INTERVAL_MS ||
      plan.seed !== 42 || plan.paceMs !== 250 || plan.stages.length !== 2 ||
      !plan.stages.includes('comparison') || !plan.stages.includes('token_activity'))) {
    throw new ProbeError('INVALID_WORKLOAD')
  }
  if (sustained && !stability && (plan.paceMs < 250 || options.concurrency * options.maxCyclesPerWorker > MAX_DURATION_CYCLES)) {
    throw new ProbeError('INVALID_WORKLOAD')
  }
  // Chromium contexts can share the host clipboard; never race real copies.
  // The sequential fixture still covers both clipboard scenarios.
  if (options.concurrency > 1 && plan.stages.some(stage => ['variables', 'transfer'].includes(stage))) {
    throw new ProbeError('CONCURRENT_CLIPBOARD_UNSUPPORTED')
  }
  const scenario = Object.freeze({ seed: plan.seed, paceMs: plan.paceMs,
    counts: Object.freeze(Object.fromEntries(STAGES.map(stage => [stage, plan.stages.filter(value => value === stage).length]))) })
  return Object.freeze({ ...Object.fromEntries(Object.keys(bounds).map(key => [key, options[key]])), scenario, ...(sustained ? { execution: 'duration' } : {}), ...(persistent ? { sessionMode: 'persistent' } : {}), ...(stability ? { profile: 'stability' } : {}) })
}

// Internal admission scheduler: no browser/API access. The deadline and
// cancellation stop new cycles, never interrupt an in-flight mutation.
export async function scheduleFixture(plan, cycle, {
  signal, notify = () => {}, now = () => performance.now(), sleep = delay, finishWorker = async () => true,
} = {}) {
  const startedAt = new Date().toISOString()
  const start = now()
  let active = 0
  let peak = 0
  let started = 0
  let passed = 0
  let failed = 0
  let stopped = false
  let reportingFailed = false
  let finalizationFailed = false
  let reason = 'CYCLE_LIMIT'
  let capped = false
  function publish(event) {
    try {
      notify(event)
    } catch {
      reportingFailed = true
      stopped = true
    }
  }
  async function idle(ms) {
    if (!signal?.aborted && ms > 0) {
      try {
        await sleep(ms, undefined, { signal })
      } catch (error) {
        if (!signal?.aborted) {
          throw error
        }
      }
    }
  }
  publish({ event: 'WORKLOAD_PHASE', phase: 'warmup', at: new Date().toISOString() })
  await idle(plan.warmupMs)
  const deadline = now() + plan.durationMs
  publish({ event: 'WORKLOAD_PHASE', phase: 'active', at: new Date().toISOString() })

  async function worker(workerIndex) {
    for (let cycleIndex = 1; cycleIndex <= plan.maxCyclesPerWorker; cycleIndex += 1) {
      if (signal?.aborted || stopped) {
        return
      }
      if (now() >= deadline) {
        reason = 'DURATION_LIMIT'
        return
      }
      // Synchronous admission and accounting before yielding to another worker.
      const identity = { workerIndex, cycleIndex }
      active += 1
      started += 1
      peak = Math.max(peak, active)
      const began = now()
      publish({ event: 'CYCLE_START', ...identity, active, at: new Date().toISOString() })
      let status = 'FAIL'
      try {
        if (reportingFailed) {
          failed += 1
          return
        }
        const result = await cycle(identity)
        if (result?.status === 'PASS') {
          status = 'PASS'
          passed += 1
        } else {
          failed += 1
          stopped = true
        }
      } catch {
        // Never expose exception bodies or retry uncertain mutations.
        failed += 1
        stopped = true
      } finally {
        active -= 1
        publish({ event: 'CYCLE_END', ...identity, active, status,
          elapsedMs: Math.round(now() - began), at: new Date().toISOString() })
      }
      // Bound repeated logins even for very fast scenarios. The wait is
      // cancellable, and never extends the admission window.
      if (plan.execution === 'duration' && !stopped && !signal?.aborted) {
        const wakeAt = Math.min(deadline, began + (plan.profile === 'stability' ? STABILITY_INTERVAL_MS : MIN_CYCLE_INTERVAL_MS))
        // Timers can return before a fractional monotonic deadline. Recheck
        // before admission or exhaustion so an early wake is not a cap failure.
        while (!stopped && !signal?.aborted) {
          const remaining = wakeAt - now()
          if (remaining <= 0) {
            break
          }
          await idle(Math.ceil(remaining))
        }
      }
    }
    // One exhausted worker before the deadline means the requested
    // concurrency cannot be sustained. Stop admission for all peers.
    if (plan.execution === 'duration' && !stopped && !signal?.aborted && now() < deadline) {
      capped = true
      stopped = true
    }
  }

  // Wait for all admitted sessions, including peers of failed sessions.
  await Promise.all(Array.from({ length: plan.concurrency }, async (_, index) => {
    try {
      await worker(index + 1)
    } finally {
      try {
        if (!await finishWorker(index + 1)) {
          finalizationFailed = true
          stopped = true
        }
      } catch {
        finalizationFailed = true
        stopped = true
      }
    }
  }))
  if (plan.execution === 'duration' && !capped && now() >= deadline) {
    reason = 'DURATION_LIMIT'
  }
  if (capped) {
    reason = 'CYCLE_LIMIT'
  }
  if (failed > 0) {
    reason = 'CYCLE_FAILED'
  } else if (finalizationFailed) {
    reason = 'SESSION_FINALIZATION_FAILED'
  } else if (signal?.aborted) {
    reason = 'CANCELLED'
  }
  publish({ event: 'WORKLOAD_PHASE', phase: 'cooldown', at: new Date().toISOString() })
  await idle(plan.cooldownMs)
  if (signal?.aborted && failed === 0) {
    reason = 'CANCELLED'
  }
  if (reportingFailed) {
    reason = 'REPORTING_FAILED'
  }
  return { event: 'WORKLOAD_END', startedAt, endedAt: new Date().toISOString(),
    elapsedMs: Math.round(now() - start), started, passed, failed, peakConcurrency: peak,
    status: failed > 0 || finalizationFailed || started === 0 || reason === 'CANCELLED' || reportingFailed ||
      (plan.execution === 'duration' && reason !== 'DURATION_LIMIT') ? 'FAIL' : 'PASS', reason }
}

// Disposable loopback only, an exclusive directory and one journal per cycle.
// Every probe owns its browser, context, run ID and ownership manifest.
// This is not a deployed-target CLI or a resource measurement.
export function runFixtureWorkload(config, inputs) {
  return runWorkload(config, inputs)
}

// Separate entry point; fixture callers can never opt into deployment mode via
// an input property. No network access occurs until authorization and plan pass.
export async function runDeploymentWorkload(config, inputs, grant) {
  assertDeployment(config, inputs.journalDir, grant)
  return runWorkload(config, inputs, grant)
}

async function runWorkload(config, { journalDir, options, signal, emit = () => {} }, deploymentGrant) {
  if (typeof journalDir !== 'string' || !journalDir.trim() ||
      typeof config.username !== 'string' || typeof config.password !== 'string') {
    throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
  }
  if (deploymentGrant === undefined) {
    assertFixture(config, journalDir)
  } else {
    assertDeployment(config, journalDir, deploymentGrant)
  }
  if (signal !== undefined && !(signal instanceof AbortSignal)) {
    throw new ProbeError('INVALID_WORKLOAD')
  }
  const plan = workloadPlan(options)
  const dir = resolve(journalDir)
  await mkdir(dir, { mode: 0o700 }) // no reuse, no recursive creation
  const workloadId = randomUUID()
  await writeFile(join(dir, 'plan.json'), JSON.stringify({ workloadId, ...plan, ...(deploymentGrant ? {
    mode: 'deployment', targetHash: createHash('sha256').update(config.origin).digest('hex'),
  } : {}) }) + '\n', { flag: 'wx', mode: 0o600 })
  let targetInfo
  if (deploymentGrant !== undefined) {
    targetInfo = { workloadId, ...await collectTargetInfo(config, { signal }) }
    await writeFile(join(dir, 'info.json'), JSON.stringify(targetInfo, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    emit({ event: 'TARGET_INFO', workloadId, status: targetInfo.status, reason: targetInfo.reason })
  }
  const collector = reportCollector(plan)
  const notify = event => {
    collector.collect(event)
    if (event.event !== 'NETWORK') {
      emit({ ...event, workloadId })
    }
  }
  notify({ event: 'WORKLOAD_START', ...plan, startedAt: new Date().toISOString() })
  const sessions = new Map()
  const sessionFinalizations = []
  const result = await scheduleFixture(plan, async identity => {
    const inputs = {
      session: true,
      workspaceJournal: join(dir, 'worker-' + identity.workerIndex + '-cycle-' + identity.cycleIndex + '.jsonl'),
      scenario: plan.scenario,
      deploymentGrant,
      emit: event => notify({ ...event, ...identity }),
    }
    let cycle
    if (plan.sessionMode === 'persistent') {
      if (!sessions.has(identity.workerIndex)) {
        sessions.set(identity.workerIndex, persistentProbe(config))
      }
      cycle = await sessions.get(identity.workerIndex).cycle(inputs)
    } else {
      cycle = await probe(config, inputs)
    }
    // In duration mode, reconcile this cycle before admitting another.
    if (plan.execution === 'duration' && cycle.status === 'PASS' &&
        !await collector.verifyCycle(dir, identity)) {
      return { status: 'FAIL' }
    }
    return cycle
  }, { signal, notify, finishWorker: async workerIndex => {
    const session = sessions.get(workerIndex)
    if (!session) {
      return true
    }
    const end = await session.close()
    sessionFinalizations.push({ workerIndex, ...end })
    emit({ event: 'SESSION_FINALIZATION', workloadId, workerIndex, status: end.status, code: end.code })
    return end.status === 'PASS'
  } })
  const report = await collector.finish(result, dir, workloadId)
  if (plan.sessionMode === 'persistent') {
    report.sessionMode = 'persistent'
    report.sessionFinalizations = sessionFinalizations.sort((a, b) => a.workerIndex - b.workerIndex)
  }
  if (plan.profile === 'stability') {
    report.profile = 'stability'
  }
  if (targetInfo !== undefined) {
    report.targetInfo = targetInfo
  }
  await writeFile(join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  const outcome = { ...result, status: report.status, reason: report.reason }
  notify(outcome)
  return { ...outcome, workloadId }
}
