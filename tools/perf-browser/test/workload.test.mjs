import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workloadPlan, scheduleFixture, runFixtureWorkload } from '../src/workload.mjs'
import { parseSessionConfig } from '../src/config.mjs'

const options = { concurrency: 2, maxCyclesPerWorker: 2, durationMs: 1000, warmupMs: 0, cooldownMs: 0,
  scenario: { seed: 42, paceMs: 0, counts: { variables: 0, transfer: 0, comparison: 0, token_activity: 1 } } }
const pass = { status: 'PASS' }

test('workload requires bounded explicit plan and prevents parallel clipboard races', () => {
  const plan = workloadPlan(options)
  assert.deepEqual(plan, options)
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.scenario) && Object.isFrozen(plan.scenario.counts))
  for (const invalid of [null, {}, { ...options, concurrency: 0 }, { ...options, concurrency: 3 },
    { ...options, maxCyclesPerWorker: 3 }, { ...options, durationMs: 999 }, { ...options, durationMs: 120001 },
    { ...options, warmupMs: 5001 }, { ...options, cooldownMs: -1 },
    { ...options, maxCyclesPerWorker: 1.5 }, { ...options, target: 'private' },
    { ...options, scenario: undefined }]) {
    assert.throws(() => workloadPlan(invalid), { code: 'INVALID_WORKLOAD' })
  }
  for (const stage of ['variables', 'transfer']) {
    const scenario = { ...options.scenario, counts: { ...options.scenario.counts, [stage]: 1 } }
    assert.throws(() => workloadPlan({ ...options, scenario }), { code: 'CONCURRENT_CLIPBOARD_UNSUPPORTED' })
    assert.equal(workloadPlan({ ...options, concurrency: 1, scenario }).scenario.counts[stage], 1)
  }
})

test('two workers overlap, each serially bounded, and idle observation windows surround all cycles', async () => {
  const events = []
  let release
  const barrier = new Promise(resolve => { release = resolve })
  let entered = 0
  const result = await scheduleFixture(workloadPlan({ ...options, warmupMs: 10, cooldownMs: 20 }), async identity => {
    entered += 1
    if (entered === 2) {
      release()
    }
    await barrier
    assert.ok(identity.workerIndex <= 2 && identity.cycleIndex <= 2)
    return pass
  }, { now: () => 0, sleep: async ms => { events.push(['idle', ms]) }, notify: event => events.push(event) })
  assert.deepEqual([result.started, result.passed, result.failed, result.peakConcurrency, result.reason, result.status],
    [4, 4, 0, 2, 'CYCLE_LIMIT', 'PASS'])
  assert.equal(events[0].phase, 'warmup')
  assert.deepEqual(events[1], ['idle', 10])
  assert.equal(events[2].phase, 'active')
  assert.equal(events.at(-2).phase, 'cooldown')
  assert.deepEqual(events.at(-1), ['idle', 20])
  for (const index of [1, 2]) {
    assert.deepEqual(events.filter(event => event.event === 'CYCLE_START' && event.workerIndex === index).map(event => event.cycleIndex), [1, 2])
  }
})

test('deadline stops new admission but does not interrupt already admitted cycle', async () => {
  let time = 0
  const result = await scheduleFixture(workloadPlan({ ...options, concurrency: 1 }), async () => {
    time = 1500
    return pass
  }, { now: () => time })
  assert.deepEqual([result.started, result.passed, result.reason, result.status, result.elapsedMs],
    [1, 1, 'DURATION_LIMIT', 'PASS', 1500])
})

test('cancellation drains both active cycles and starts no later cycle', async () => {
  const controller = new AbortController()
  const result = await scheduleFixture(workloadPlan(options), async ({ workerIndex }) => {
    if (workerIndex === 2) {
      controller.abort()
    }
    await Promise.resolve()
    return pass
  }, { signal: controller.signal })
  assert.deepEqual([result.started, result.passed, result.failed, result.reason, result.status],
    [2, 2, 0, 'CANCELLED', 'FAIL'])
})

test('a failed cycle stops new admissions, drains peer and redacts thrown errors', async () => {
  const events = []
  let release
  const peer = new Promise(resolve => { release = resolve })
  let failed
  const ready = new Promise(resolve => { failed = resolve })
  const task = scheduleFixture(workloadPlan(options), async ({ workerIndex }) => {
    if (workerIndex === 1) {
      await ready
      throw new Error('private detail')
    }
    failed()
    await peer
    return pass
  }, { notify: event => {
    events.push(event)
    if (event.event === 'CYCLE_END' && event.status === 'FAIL') {
      release()
    }
  } })
  const result = await task
  assert.deepEqual([result.started, result.passed, result.failed, result.reason, result.status],
    [2, 1, 1, 'CYCLE_FAILED', 'FAIL'])
  assert.ok(!JSON.stringify(events).includes('private detail'))
})

test('pre-cancellation and failed event publication admit no subsequent work', async () => {
  const controller = new AbortController()
  controller.abort()
  const cancelled = await scheduleFixture(workloadPlan(options), async () => assert.fail('unexpected cycle'),
    { signal: controller.signal })
  assert.equal(cancelled.started, 0)
  assert.equal(cancelled.reason, 'CANCELLED')
  const reportFailure = await scheduleFixture(workloadPlan(options), async () => assert.fail('unexpected cycle'),
    { notify: () => { throw new Error('private detail') } })
  assert.equal(reportFailure.started, 0)
  assert.equal(reportFailure.reason, 'REPORTING_FAILED')
  const startFailure = await scheduleFixture(workloadPlan(options), async () => assert.fail('unexpected cycle'), {
    notify: event => {
      if (event.event === 'CYCLE_START') {
        throw new Error('private detail')
      }
    },
  })
  assert.equal(startFailure.started, 1)
  assert.equal(startFailure.failed, 1)
  assert.equal(startFailure.reason, 'REPORTING_FAILED')
})

test('wrapper rejects remote targets, refuses journal reuse and creates a secret-free exclusive plan', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-workload-test-'))
  const journalDir = join(dir, 'new')
  const env = { ENVSHELF_PERF_USERNAME: 'synthetic-user', ENVSHELF_PERF_PASSWORD: 'Synthetic-secret-A1' }
  const remote = parseSessionConfig(['--target', 'https://test.example.com'], env)
  const local = parseSessionConfig(['--target', 'http://127.0.0.1:8080'], env)
  const controller = new AbortController()
  controller.abort()
  try {
    await assert.rejects(runFixtureWorkload(remote, { journalDir, options, signal: controller.signal }), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
    await assert.rejects(runFixtureWorkload(local, { journalDir: dir, options, signal: controller.signal }), { code: 'EEXIST' })
    const result = await runFixtureWorkload(local, { journalDir, options, signal: controller.signal })
    assert.equal(result.reason, 'CANCELLED')
    assert.equal(result.started, 0)
    const report = JSON.parse(await readFile(join(journalDir, 'report.json'), 'utf8'))
    assert.equal(report.reason, 'CANCELLED')
    assert.equal(report.evidence.complete, true)
    assert.equal(report.actions.total, 0)
    assert.equal(report.actions.latencyMs.p99, null)
    const manifest = await readFile(join(journalDir, 'plan.json'), 'utf8')
    const { workloadId, ...recorded } = JSON.parse(manifest)
    assert.equal(workloadId, result.workloadId)
    assert.deepEqual(recorded, options)
    assert.ok(!manifest.includes(env.ENVSHELF_PERF_PASSWORD) && !manifest.includes(env.ENVSHELF_PERF_USERNAME) && !manifest.includes(local.target))
    await assert.rejects(runFixtureWorkload(local, { journalDir, options, signal: controller.signal }), { code: 'EEXIST' })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

const sustainedOptions = { ...options, execution: 'duration', concurrency: 1, maxCyclesPerWorker: 240,
  durationMs: 300000, warmupMs: 60000, cooldownMs: 300000,
  scenario: { ...options.scenario, paceMs: 250 } }

test('duration mode accepts 5/15/30/60 minutes with explicit safe bounds only', () => {
  for (const minutes of [5, 15, 30, 60]) {
    const input = { ...sustainedOptions, durationMs: minutes * 60000 }
    assert.deepEqual(workloadPlan(input), input)
  }
  for (const invalid of [{ execution: 'other' }, { concurrency: 11 }, { concurrency: 2 }, { durationMs: 3600001 },
    { warmupMs: 300001 }, { cooldownMs: 300001 }, { maxCyclesPerWorker: 241 },
    { scenario: { ...sustainedOptions.scenario, paceMs: 249 } }]) {
    assert.throws(() => workloadPlan({ ...sustainedOptions, ...invalid }), { code: 'INVALID_WORKLOAD' })
  }
})

test('one-hour duration runs bounded serial cycles, spaces admissions, and includes observation windows', async () => {
  let time = 0
  const starts = []
  const plan = workloadPlan({ ...sustainedOptions, durationMs: 3600000 })
  const result = await scheduleFixture(plan, async ({ cycleIndex }) => {
    starts.push(time)
    assert.equal(cycleIndex, starts.length)
    time += 2000
    return pass
  }, { now: () => time, sleep: async ms => { time += ms } })
  assert.equal(result.started, 240)
  assert.equal(result.passed, 240)
  assert.equal(starts[0], 60000)
  assert.equal(starts.at(-1), 60000 + 239 * 15000)
  assert.equal(result.elapsedMs, 3960000)
  assert.equal(result.reason, 'DURATION_LIMIT')
  assert.equal(result.status, 'PASS')
})

test('duration drains the final cycle; early cycle cap is not a duration pass', async () => {
  const base = { ...sustainedOptions, durationMs: 30000, warmupMs: 0, cooldownMs: 0 }
  let time = 0
  const clock = { now: () => time, sleep: async ms => { time += ms } }
  const drain = await scheduleFixture(workloadPlan(base), async () => {
    time += 18000
    return pass
  }, clock)
  assert.deepEqual([drain.started, drain.passed, drain.elapsedMs, drain.reason, drain.status],
    [2, 2, 36000, 'DURATION_LIMIT', 'PASS'])
  time = 0
  const capped = await scheduleFixture(workloadPlan({ ...base, maxCyclesPerWorker: 1 }), async () => {
    time += 2000
    return pass
  }, clock)
  assert.deepEqual([capped.started, capped.passed, capped.reason, capped.status], [1, 1, 'CYCLE_LIMIT', 'FAIL'])
})

test('duration stops on failure and cancellation during inter-cycle wait', async () => {
  const base = workloadPlan({ ...sustainedOptions, warmupMs: 0, cooldownMs: 0 })
  let time = 0
  const clock = { now: () => time, sleep: async ms => { time += ms } }
  const failed = await scheduleFixture(base, async ({ cycleIndex }) => {
    if (cycleIndex === 2) {
      return { status: 'FAIL' }
    }
    return pass
  }, clock)
  assert.deepEqual([failed.started, failed.passed, failed.failed, failed.reason, failed.status],
    [2, 1, 1, 'CYCLE_FAILED', 'FAIL'])
  const controller = new AbortController()
  const cancelled = await scheduleFixture(base, async () => pass, {
    signal: controller.signal, now: () => 0, sleep: async () => { controller.abort() },
  })
  assert.deepEqual([cancelled.started, cancelled.passed, cancelled.reason, cancelled.status],
    [1, 1, 'CANCELLED', 'FAIL'])
})

test('duration concurrency allows 1–10 workers within the shared cycle budget, without clipboard races', () => {
  for (const concurrency of [1, 2, 5, 10]) {
    const input = { ...sustainedOptions, concurrency, maxCyclesPerWorker: Math.floor(240 / concurrency) }
    assert.deepEqual(workloadPlan(input), input)
  }
  for (const stage of ['variables', 'transfer']) {
    const plan = { ...sustainedOptions, concurrency: 2, maxCyclesPerWorker: 120,
      scenario: { ...sustainedOptions.scenario, counts: { ...sustainedOptions.scenario.counts, [stage]: 1 } } }
    assert.throws(() => workloadPlan(plan), { code: 'CONCURRENT_CLIPBOARD_UNSUPPORTED' })
  }
})

test('duration admits ten peers, drains at deadline and never schedules a second cycle', async () => {
  const plan = workloadPlan({ ...sustainedOptions, concurrency: 10, maxCyclesPerWorker: 24,
    warmupMs: 0, cooldownMs: 0, durationMs: 1000 })
  let time = 0
  let release
  const barrier = new Promise(resolve => { release = resolve })
  const identities = []
  const result = await scheduleFixture(plan, async identity => {
    identities.push(identity)
    if (identities.length === 10) {
      time = 2000
      release()
    }
    await barrier
    return pass
  }, { now: () => time })
  assert.equal(new Set(identities.map(item => item.workerIndex)).size, 10)
  assert.ok(identities.every(item => item.cycleIndex === 1))
  assert.deepEqual([result.started, result.passed, result.failed, result.peakConcurrency, result.reason, result.status],
    [10, 10, 0, 10, 'DURATION_LIMIT', 'PASS'])
})

test('a duration worker reaching its cap stops peers even if drain crosses the deadline', async () => {
  const plan = workloadPlan({ ...sustainedOptions, concurrency: 2, maxCyclesPerWorker: 1,
    warmupMs: 0, cooldownMs: 0, durationMs: 30000 })
  let time = 0
  let release
  const peer = new Promise(resolve => { release = resolve })
  const result = await scheduleFixture(plan, async ({ workerIndex }) => {
    if (workerIndex === 2) {
      await peer
      time = 40000
    }
    return pass
  }, { now: () => time, sleep: async ms => {
    time += ms
    // Release the peer only after the capped worker exits its interval.
    setImmediate(release)
  } })
  assert.deepEqual([result.started, result.passed, result.failed, result.peakConcurrency, result.reason, result.status],
    [2, 2, 0, 2, 'CYCLE_LIMIT', 'FAIL'])
})

test('concurrent duration failure and cancellation stop every subsequent admission', async () => {
  const plan = workloadPlan({ ...sustainedOptions, concurrency: 2, maxCyclesPerWorker: 120,
    warmupMs: 0, cooldownMs: 0 })
  for (const cancelled of [false, true]) {
    const controller = new AbortController()
    let release
    const peer = new Promise(resolve => { release = resolve })
    const result = await scheduleFixture(plan, async ({ workerIndex, cycleIndex }) => {
      assert.equal(cycleIndex, 1)
      if (workerIndex === 1) {
        await peer
        return pass
      }
      if (cancelled) {
        controller.abort()
      }
      return { status: cancelled ? 'PASS' : 'FAIL' }
    }, { signal: controller.signal, now: () => 0, notify: event => {
      if (event.event === 'CYCLE_END' && event.workerIndex === 2) {
        release()
      }
    } })
    assert.deepEqual([result.started, result.passed, result.failed, result.peakConcurrency, result.reason, result.status],
      [2, cancelled ? 2 : 1, cancelled ? 0 : 1, 2, cancelled ? 'CANCELLED' : 'CYCLE_FAILED', 'FAIL'])
  }
})

test('persistent mode is explicit and finalization failure stops the duration schedule', async () => {
  const plan = workloadPlan({ execution: 'duration', sessionMode: 'persistent',
    concurrency: 1, maxCyclesPerWorker: 2, durationMs: 1000, warmupMs: 0, cooldownMs: 0,
    scenario: { seed: 42, paceMs: 250, counts: { variables: 0, transfer: 0, comparison: 1, token_activity: 1 } } })
  assert.equal(plan.sessionMode, 'persistent')
  assert.throws(() => workloadPlan({ ...plan, execution: undefined }), { code: 'INVALID_WORKLOAD' })
  assert.throws(() => workloadPlan({ ...plan, sessionMode: 'invalid' }), { code: 'INVALID_WORKLOAD' })
  let now = 0
  let finalized = 0
  const events = []
  const result = await scheduleFixture(plan, async () => {
    now += 1001
    return { status: 'PASS' }
  }, {
    now: () => now, sleep: async ms => { now += ms }, notify: e => events.push(e),
    finishWorker: async worker => {
      assert.equal(worker, 1)
      finalized += 1
      assert.ok(!events.some(e => e.phase === 'cooldown'))
      return false
    },
  })
  assert.equal(finalized, 1)
  assert.equal(result.status, 'FAIL')
  assert.equal(result.reason, 'SESSION_FINALIZATION_FAILED')
  assert.equal(result.passed, 1)
})

test('stability plans are explicit fixed bounded persistent 5-worker profiles; legacy unchanged', async () => {
  for (const minutes of [30, 60, 120]) {
    const raw = JSON.parse(await readFile(new URL('../stability-' + minutes + '.example.json', import.meta.url), 'utf8'))
    const plan = workloadPlan(raw)
    assert.deepEqual(plan, raw)
    assert.equal(plan.durationMs, minutes * 60000)
    assert.equal(plan.maxCyclesPerWorker, minutes * 2)
    assert.equal(plan.concurrency, 5)
    for (const bad of [{ concurrency: 10 }, { maxCyclesPerWorker: plan.maxCyclesPerWorker + 1 },
      { durationMs: plan.durationMs + 1 }, { sessionMode: 'lifecycle' }, { profile: 'other' },
      { warmupMs: 0 }, { scenario: { ...plan.scenario, paceMs: 249 } },
      { scenario: { ...plan.scenario, counts: { ...plan.scenario.counts, comparison: 2 } } }]) {
      assert.throws(() => workloadPlan({ ...plan, ...bad }), { code: 'INVALID_WORKLOAD' })
    }
    const { profile, ...legacy } = raw
    assert.throws(() => workloadPlan(legacy), { code: 'INVALID_WORKLOAD' })
  }
})

test('virtual clock sustains five independent workers at 30-second cadence for all stability durations', async () => {
  for (const minutes of [30, 60, 120]) {
    const plan = workloadPlan(JSON.parse(await readFile(new URL('../stability-' + minutes + '.example.json', import.meta.url), 'utf8')))
    let time = 0
    const sleepers = []
    const starts = new Map()
    let finalizations = 0
    let done = false
    const task = scheduleFixture(plan, async ({ workerIndex, cycleIndex }) => {
      const times = starts.get(workerIndex) ?? []
      assert.equal(cycleIndex, times.length + 1)
      times.push(time)
      starts.set(workerIndex, times)
      return pass
    }, { now: () => time, sleep: ms => new Promise(resolve => sleepers.push({ at: time + ms, resolve })),
      finishWorker: async () => { finalizations++; return true } }).finally(() => { done = true })
    for (let iteration = 0; !done && iteration < 500; iteration++) {
      await new Promise(resolve => setImmediate(resolve))
      if (done) {
        break
      }
      assert.ok(sleepers.length > 0)
      time = Math.min(...sleepers.map(s => s.at))
      for (let i = sleepers.length - 1; i >= 0; i--) {
        if (sleepers[i].at === time) {
          sleepers.splice(i, 1)[0].resolve()
        }
      }
    }
    assert.equal(done, true)
    const result = await task
    assert.equal(result.status, 'PASS')
    assert.equal(result.reason, 'DURATION_LIMIT')
    assert.equal(result.started, minutes * 10)
    assert.equal(result.passed, result.started)
    assert.equal(result.peakConcurrency, 5)
    assert.equal(finalizations, 5)
    assert.equal(result.elapsedMs, plan.durationMs + 360000)
    for (const times of starts.values()) {
      assert.equal(times.length, minutes * 2)
      assert.ok(times.every((t, i) => i === 0 || t - times[i - 1] === 30000))
    }
  }
})

test('early timer wakes never admit before interval or falsely exhaust a stability cap', async () => {
  for (const minutes of [30, 60, 120]) {
    const plan = workloadPlan(JSON.parse(await readFile(new URL('../stability-' + minutes + '.example.json', import.meta.url), 'utf8')))
    let time = 0
    const sleepers = []
    const starts = new Map()
    let done = false
    const task = scheduleFixture(plan, async ({ workerIndex }) => {
      const times = starts.get(workerIndex) ?? []
      times.push(time)
      starts.set(workerIndex, times)
      return pass
    }, {
      now: () => time,
      // Model a fractional early timer return after each long pacing wait.
      // A subsequent short wait advances the monotonic clock normally.
      sleep: ms => new Promise(resolve => sleepers.push({
        at: time + (ms > 1 && ms <= 30000 ? ms - 0.25 : ms), resolve,
      })),
    }).finally(() => { done = true })
    for (let iteration = 0; !done && iteration < 1500; iteration++) {
      await new Promise(resolve => setImmediate(resolve))
      if (done) {
        break
      }
      assert.ok(sleepers.length > 0)
      time = Math.min(...sleepers.map(s => s.at))
      for (let i = sleepers.length - 1; i >= 0; i--) {
        if (sleepers[i].at === time) {
          sleepers.splice(i, 1)[0].resolve()
        }
      }
    }
    assert.equal(done, true)
    const result = await task
    assert.equal(result.status, 'PASS')
    assert.equal(result.reason, 'DURATION_LIMIT')
    assert.equal(result.started, minutes * 10)
    assert.equal(result.passed, result.started)
    assert.equal(result.peakConcurrency, 5)
    assert.ok(result.elapsedMs >= plan.durationMs + plan.warmupMs + plan.cooldownMs)
    for (const times of starts.values()) {
      assert.equal(times.length, minutes * 2)
      assert.ok(times.every((t, i) => t < plan.warmupMs + plan.durationMs &&
        (i === 0 || t - times[i - 1] >= 30000)))
    }
  }
})
