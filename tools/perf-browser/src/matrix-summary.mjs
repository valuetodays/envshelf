// Offline aggregation of bounded, already redacted driver evidence.
import { lstat, readFile, writeFile, unlink } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { pathToFileURL } from 'node:url'

const WORKERS = [1, 2, 5, 10]
const PHASES = ['warmup', 'active', 'cooldown']
const UNITS = { up: 'boolean', uptime: 'seconds', rss: 'bytes', heap: 'bytes', goroutines: 'count',
  cpu: 'percent_one_core', db: 'bytes', wal: 'bytes', inFlight: 'count', gcCount: 'count', gcPause: 'seconds' }
const SERVER = { requestsPerSecond: 'requests_per_second', meanSeconds: 'seconds', p95Seconds: 'seconds' }
const ACTIONS = ['login', 'session_reload', 'logout', 'signed_out_reload', 'create_project',
  'switch_project', 'rename_project', 'delete_project', 'create_environment', 'switch_environment',
  'rename_environment', 'delete_environment', 'create_compare_entry', 'compare_environments',
  'filter_comparison', 'refresh_comparison', 'reveal_comparison', 'hide_comparison', 'delete_compare_entry',
  'create_token', 'view_token', 'revoke_token', 'delete_token', 'query_token_activity']
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,75}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/
const num = x => typeof x === 'number' && Number.isFinite(x) && x >= 0
const count = x => Number.isSafeInteger(x) && x >= 0
const time = x => typeof x === 'string' && UTC.test(x) && Number.isFinite(Date.parse(x))
const oneOf = (x, values) => values.includes(x) ? x : null
const nullable = x => num(x) ? x : null
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
function requireValid(condition) {
  if (!condition) {
    throw new Error('INVALID_EVIDENCE')
  }
}
async function boundedFile(path, limit) {
  const stat = await lstat(path)
  requireValid(stat.isFile() && stat.size <= limit)
  const data = await readFile(path, 'utf8')
  requireValid(Buffer.byteLength(data) <= limit)
  return data
}
async function optionalJSON(path, limit = 2 * 1024 * 1024) {
  try {
    return { state: 'PRESENT', data: JSON.parse(await boundedFile(path, limit)) }
  } catch (error) {
    return { state: error?.code === 'ENOENT' ? 'MISSING' : 'INVALID', data: null }
  }
}
function manifest(raw, id) {
  requireValid(raw.endsWith('\n'))
  const events = raw.trimEnd().split('\n').map(line => JSON.parse(line))
  const start = events.shift()
  requireValid(start?.event === 'MATRIX_START' && start.schemaVersion === 1 && start.matrixId === id &&
    same(start.workers, WORKERS) && time(start.startedAt))
  const sessionMode = start.sessionMode ?? 'lifecycle'
  requireValid(oneOf(sessionMode, ['lifecycle', 'persistent']))
  const stages = WORKERS.map(workers => ({ workers, runId: id + '-w' + workers, startedAt: null,
    endedAt: null, exitCode: null }))
  let index = 0
  let pending = false
  let cursor = Date.parse(start.startedAt)
  let end = null
  let stopped = false
  for (const e of events) {
    requireValid(!end)
    const stage = stages[index]
    if (e.event === 'STAGE_START') {
      requireValid(stage && !pending && !stopped && e.workers === stage.workers && e.runId === stage.runId &&
        time(e.startedAt) && Date.parse(e.startedAt) >= cursor)
      stage.startedAt = e.startedAt
      cursor = Date.parse(e.startedAt)
      pending = true
    } else if (e.event === 'STAGE_END') {
      requireValid(stage && pending && e.workers === stage.workers && e.runId === stage.runId &&
        time(e.endedAt) && Date.parse(e.endedAt) >= cursor && count(e.exitCode) && e.exitCode <= 255)
      stage.endedAt = e.endedAt
      stage.exitCode = e.exitCode
      cursor = Date.parse(e.endedAt)
      pending = false
      stopped = e.exitCode !== 0
      index++
    } else if (e.event === 'MATRIX_END') {
      const expected = stopped ? 'STOPPED' : 'COMPLETE'
      requireValid(!pending && (stopped || index === WORKERS.length) && e.status === expected &&
        e.exitCode === stages[index - 1]?.exitCode && e.completedStages === index - Number(stopped) &&
        time(e.endedAt) && Date.parse(e.endedAt) >= cursor)
      end = { status: expected, endedAt: e.endedAt, exitCode: e.exitCode }
    } else {
      requireValid(false)
    }
  }
  return { matrixId: id, sessionMode, startedAt: start.startedAt,
    ...(end ?? { status: 'INCOMPLETE', endedAt: null, exitCode: null }), stages }
}
function latency(v) {
  if (!v || !count(v.samples)) {
    return null
  }
  const values = ['min', 'max', 'mean', 'p50', 'p95', 'p99']
  if (!values.every(key => v.samples === 0 ? v[key] === null : num(v[key]))) {
    return null
  }
  return { samples: v.samples, ...Object.fromEntries(values.map(key => [key, v[key]])) }
}
function stats(v) {
  requireValid(v && [v.total, v.passed, v.failed].every(count) && v.total === v.passed + v.failed)
  const times = latency(v.latencyMs)
  requireValid(times && times.samples === v.passed)
  return { total: v.total, passed: v.passed, failed: v.failed,
    successRate: v.total ? v.passed / v.total : null, latencyMs: times }
}
function planIdentity(p, stage, mode) {
  requireValid(p && UUID.test(p.workloadId) && p.concurrency === stage.workers && p.mode === 'deployment' &&
    p.execution === 'duration' && p.profile === undefined && (p.sessionMode ?? 'lifecycle') === mode &&
    /^[0-9a-f]{64}$/.test(p.targetHash) &&
    [p.maxCyclesPerWorker, p.durationMs, p.warmupMs, p.cooldownMs, p.scenario?.seed, p.scenario?.paceMs].every(count) &&
    p.maxCyclesPerWorker > 0 && p.durationMs > 0 && p.maxCyclesPerWorker * stage.workers <= 240)
  const counts = Object.fromEntries(['variables', 'transfer', 'comparison', 'token_activity'].map(k => [k, p.scenario.counts?.[k]]))
  requireValid(Object.values(counts).every(count))
  return { targetHash: p.targetHash, sessionMode: mode, durationMs: p.durationMs, warmupMs: p.warmupMs,
    cooldownMs: p.cooldownMs, cycleBudget: p.maxCyclesPerWorker * stage.workers,
    scenario: { seed: p.scenario.seed, paceMs: p.scenario.paceMs, counts } }
}
function runtime(v, workloadId) {
  const i = v?.info
  if (v?.schemaVersion !== 1 || v.workloadId !== workloadId || v.status !== 'COMPLETE' ||
      !i || !/^(?:dev|v-trial-\d{8}-\d{2}|v\d{1,9}\.\d{1,9}\.\d{1,9})$/.test(i.version) ||
      !/^[a-f0-9]{40}$/.test(i.gitCommit) || !time(i.startedAt)) {
    return null
  }
  return { version: i.version, gitCommit: i.gitCommit, startedAt: i.startedAt }
}
function httpEvidence(records, expected) {
  requireValid(Array.isArray(records) && records.length === expected)
  const statusCodes = {}
  let withoutStatus = 0
  let transportFailures = 0
  let authGet401 = 0
  for (const r of records) {
    requireValid(r && oneOf(r.outcome, ['1xx', '2xx', '3xx', '4xx', '5xx', 'unknown', 'failed']))
    if (r.outcome === 'failed') {
      transportFailures++
    }
    if (r.statusCode === undefined) {
      withoutStatus++
    } else {
      requireValid(count(r.statusCode) && r.statusCode >= 100 && r.statusCode <= 599 &&
        (r.outcome === 'failed' || r.outcome === Math.floor(r.statusCode / 100) + 'xx'))
      statusCodes[r.statusCode] = (statusCodes[r.statusCode] ?? 0) + 1
      if (r.statusCode === 401 && r.outcome === '4xx' && r.method === 'GET' && r.group === 'auth') {
        authGet401++
      }
    }
  }
  return { total: expected, statusCodes, withoutStatus, transportFailures, authGet401 }
}
function workload(r, p, stage, mode) {
  const s = r?.scheduler
  requireValid(r?.schemaVersion === 1 && r.workloadId === p.workloadId &&
    (r.sessionMode ?? 'lifecycle') === mode && oneOf(r.status, ['PASS', 'FAIL']) &&
    s && [s.started, s.passed, s.failed, s.peakConcurrency].every(count) && s.started === s.passed + s.failed &&
    s.peakConcurrency <= stage.workers && time(r.startedAt) && time(r.endedAt) &&
    Date.parse(r.startedAt) >= Date.parse(stage.startedAt) &&
    (!stage.endedAt || Date.parse(r.endedAt) <= Date.parse(stage.endedAt) + 999) &&
    time(r.phases?.warmup) && time(r.phases?.active) && time(r.phases?.cooldown) &&
    Date.parse(r.phases.warmup) >= Date.parse(r.startedAt) - 1000 &&
    Date.parse(r.phases.active) >= Date.parse(r.phases.warmup) && Date.parse(r.endedAt) >= Date.parse(r.phases.cooldown))
  const activeSeconds = (Date.parse(r.phases.cooldown) - Date.parse(r.phases.active)) / 1000
  requireValid(activeSeconds >= 0)
  const cleanup = Object.fromEntries(['COMPLETE', 'RECOVERY_REQUIRED', 'MISSING', 'UNCERTAIN', 'INVALID'].map(k => [k, r.cleanup?.[k]]))
  requireValid(Object.values(cleanup).every(count) && Object.values(cleanup).reduce((a, b) => a + b, 0) === s.started)
  const actions = stats(r.actions)
  const network = stats(r.network)
  const classes = Object.fromEntries(['1xx', '2xx', '3xx', '4xx', '5xx', 'unknown', 'failed'].map(k => [k, r.network.outcomes?.[k]]))
  requireValid(Object.values(classes).every(count) && Object.values(classes).reduce((a, b) => a + b, 0) === network.total)
  const requests = httpEvidence(r.network.records, network.total)
  const finalizations = r.sessionFinalizations ?? []
  requireValid(Array.isArray(finalizations) && finalizations.length <= stage.workers)
  const finalNetwork = []
  const finalActions = []
  let finalPassed = 0
  let finalComplete = true
  const ids = new Set()
  for (const f of finalizations) {
    requireValid(count(f.workerIndex) && f.workerIndex >= 1 && f.workerIndex <= stage.workers &&
      !ids.has(f.workerIndex) && Array.isArray(f.actions) && f.actions.length <= 2 &&
      Array.isArray(f.network?.records) && f.network.records.length <= 512)
    ids.add(f.workerIndex)
    finalPassed += Number(f.status === 'PASS')
    finalComplete &&= f.network.dropped === 0 && f.network.unfinished === 0
    finalNetwork.push(...f.network.records)
    finalActions.push(...f.actions)
  }
  const final = { workers: finalizations.length, passed: finalPassed,
    actions: finalActions.length, actionsPassed: finalActions.filter(a => a.status === 'PASS').length,
    http: httpEvidence(finalNetwork, finalNetwork.length) }
  const byAction = Object.fromEntries(ACTIONS.filter(k => r.byAction?.[k]).map(k => [k, stats(r.byAction[k])]))
  const complete = r.evidence?.complete === true && r.evidence.rejected === 0 &&
    r.network.status === 'COMPLETE' && r.network.observedCycles === s.started &&
    r.network.expectedCycles === s.started && r.network.dropped === 0 && r.network.unfinished === 0 &&
    r.network.rejected === 0 && finalComplete &&
    (mode === 'lifecycle' || (final.workers === stage.workers && final.passed === stage.workers))
  return { status: r.status, complete, activeSeconds, cycles: { started: s.started, passed: s.passed, failed: s.failed,
    peakConcurrency: s.peakConcurrency }, cyclesPerMinute: activeSeconds > 0 ? s.passed * 60 / activeSeconds : null,
    actions, byAction, network: { ...network, classes, ...requests }, finalization: final, cleanup }
}
function metric(v, unit) {
  if (v?.unit !== unit || v.code !== 'OK') {
    return null
  }
  const phases = {}
  for (const p of PHASES) {
    const x = v.summary?.[p]
    if (!x || ![x.expected, x.samples, x.missing].every(count) || x.expected !== x.samples + x.missing) {
      return null
    }
    phases[p] = { expected: x.expected, samples: x.samples, missing: x.missing,
      ...Object.fromEntries(['min', 'max', 'mean', 'last'].map(k => [k, x.samples ? nullable(x[k]) : null])) }
  }
  return { unit, phases }
}
function monitoring(m, p, r) {
  if (m?.schemaVersion !== 1 || m.workloadId !== p.workloadId ||
      !PHASES.every(k => m.phases?.[k] === r.phases[k])) {
    return null
  }
  const metrics = Object.fromEntries(Object.entries(UNITS).map(([k, unit]) => [k, metric(m.metrics?.[k], unit)]))
  const server = Object.fromEntries(Object.entries(SERVER).map(([k, unit]) => [k, metric(m.serverTiming?.metrics?.[k], unit)]))
  const coverage = [...Object.values(metrics), ...Object.values(server)].every(v => v &&
    PHASES.every(k => v.phases[k].expected > 0 && v.phases[k].missing === 0 &&
      ['min', 'max', 'mean', 'last'].every(f => v.phases[k][f] !== null)))
  const uptime = m.metrics?.uptime?.points
  const steady = Array.isArray(uptime) && uptime.length > 1 && uptime.every((x, i) =>
    num(x.value) && (!i || x.value >= uptime[i - 1].value))
  const settings = { stepSeconds: nullable(m.stepSeconds), maxAgeSeconds: nullable(m.maxAgeSeconds),
    cpuRateWindowSeconds: nullable(m.cpuRateWindowSeconds), handlerRateWindowSeconds: nullable(m.serverTiming?.rateWindowSeconds) }
  return { complete: m.status === 'COMPLETE' && m.serverTiming?.status === 'COMPLETE' && coverage &&
    steady && PHASES.every(k => metrics.up?.phases[k].min === 1) && Object.values(settings).every(x => x > 0),
    settings, metrics, server }
}
async function summarizeStage(root, stage, mode) {
  if (!stage.startedAt) {
    return { ...stage, state: 'NOT_RUN' }
  }
  const dir = join(root, stage.runId)
  let dirState = 'PRESENT'
  try {
    requireValid((await lstat(dir)).isDirectory())
  } catch (error) {
    dirState = error?.code === 'ENOENT' ? 'MISSING' : 'INVALID'
  }
  const files = {}
  for (const name of ['execution', 'plan', 'info', 'report', 'metrics']) {
    files[name] = dirState === 'PRESENT'
      ? await optionalJSON(join(dir, name + '.json'), name === 'report' ? 128 * 1024 * 1024 : undefined)
      : { state: dirState, data: null }
  }
  if (dirState === 'MISSING') {
    files.execution = await optionalJSON(join(root, stage.runId + '.execution.json'))
  }
  const evidence = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.state]))
  const result = { ...stage, state: stage.exitCode === null ? 'INCOMPLETE' : stage.exitCode === 0 ? 'PASS' : 'FAIL',
    evidence, execution: null, plan: null, runtime: null, workload: null, monitoring: null, issues: [] }
  const e = files.execution.data
  if (e?.schemaVersion === 1 && e.runId === stage.runId && time(e.startedAt) && time(e.endedAt) &&
      Date.parse(e.startedAt) >= Date.parse(stage.startedAt) && stage.endedAt &&
      Date.parse(e.endedAt) <= Date.parse(stage.endedAt) && Date.parse(e.endedAt) >= Date.parse(e.startedAt) &&
      e.exitCode === stage.exitCode && num(e.elapsedSeconds)) {
    result.execution = { elapsedSeconds: e.elapsedSeconds, exitCode: e.exitCode }
  } else {
    result.issues.push('EXECUTION_UNVERIFIED')
  }
  const p = files.plan.data
  try {
    result.plan = planIdentity(p, stage, mode)
    result.workloadId = p.workloadId
  } catch {
    result.issues.push('PLAN_UNVERIFIED')
  }
  if (result.plan) {
    result.runtime = runtime(files.info.data, p.workloadId)
    if (!result.runtime) {
      result.issues.push('RUNTIME_UNVERIFIED')
    }
    try {
      const r = files.report.data
      result.workload = workload(r, p, stage, mode)
      if (!result.workload.complete || (stage.exitCode === 0 && r.status !== 'PASS') ||
          (mode === 'persistent' && stage.exitCode === 0 && result.workload.cleanup.COMPLETE !== result.workload.cycles.started)) {
        result.issues.push('WORKLOAD_INCOMPLETE')
      }
      if (!same(result.runtime, runtime(r.targetInfo, p.workloadId))) {
        result.issues.push('RUNTIME_MISMATCH')
      }
      result.monitoring = monitoring(files.metrics.data, p, r)
      if (!result.monitoring?.complete) {
        result.issues.push('MONITORING_INCOMPLETE')
      }
    } catch {
      result.issues.push('WORKLOAD_UNVERIFIED')
    }
  }
  return result
}
export async function summarizeMatrix(root, matrixId) {
  requireValid(typeof matrixId === 'string' && ID.test(matrixId))
  requireValid((await lstat(join(root, matrixId))).isDirectory())
  const m = manifest(await boundedFile(join(root, matrixId, 'matrix.jsonl'), 65536), matrixId)
  const stages = []
  for (const stage of m.stages) {
    stages.push(await summarizeStage(root, stage, m.sessionMode))
  }
  const first = stages[0]
  const conditions = {
    plan: stages.every(s => s.plan && same(s.plan, first.plan)),
    runtime: stages.every(s => s.runtime && same(s.runtime, first.runtime)),
    sampling: stages.every(s => s.monitoring && same(s.monitoring.settings, first.monitoring.settings)),
    distinctWorkloads: stages.every(s => s.workloadId) && new Set(stages.map(s => s.workloadId)).size === stages.length,
  }
  const conditionsMatched = Object.values(conditions).every(Boolean)
  const comparable = m.status === 'COMPLETE' && conditionsMatched && stages.every(s =>
    s.state === 'PASS' && s.issues.length === 0 && s.workload?.cycles.failed === 0 &&
    s.workload.actions.failed === 0 && s.workload.status === 'PASS' &&
    s.workload.network.classes['5xx'] === 0 && s.workload.network.transportFailures === 0 &&
    s.workload.cleanup.COMPLETE === s.workload.cycles.started && s.workload.cycles.peakConcurrency === s.workers &&
    s.workload.activeSeconds >= s.plan.durationMs / 1000 && s.workload.cyclesPerMinute > 0)
  const baseline = comparable ? first.workload.cyclesPerMinute : null
  for (const s of stages) {
    s.speedup = baseline ? s.workload.cyclesPerMinute / baseline : null
    s.scalingEfficiency = baseline ? s.speedup / s.workers : null
  }
  return { schemaVersion: 1, ...m, stages, elapsedSeconds: m.endedAt ?
    (Date.parse(m.endedAt) - Date.parse(m.startedAt)) / 1000 : null, conditions, conditionsMatched, comparable, observedTotals: {
      stagesWithWorkload: stages.filter(s => s.workload).length,
      cyclesPassed: stages.reduce((n, s) => n + (s.workload?.cycles.passed ?? 0), 0),
      cyclesStarted: stages.reduce((n, s) => n + (s.workload?.cycles.started ?? 0), 0),
      cycleActions: stages.reduce((n, s) => n + (s.workload?.actions.total ?? 0), 0),
      cycleRequests: stages.reduce((n, s) => n + (s.workload?.network.total ?? 0), 0),
      finalRequests: stages.reduce((n, s) => n + (s.workload?.finalization.http.total ?? 0), 0),
      finalActions: stages.reduce((n, s) => n + (s.workload?.finalization.actions ?? 0), 0),
    } }
}
const fmt = (v, factor = 1) => num(v) ? (v * factor).toFixed(2) : 'N/A'
export function matrixMarkdown(m) {
  const lines = ['# EnvShelf matrix summary', '', 'Matrix: ' + m.matrixId, '',
    'Manifest: ' + m.status + '; session mode: ' + m.sessionMode + '; comparable: ' + m.comparable,
    'Matched conditions: ' + JSON.stringify(m.conditions),
    'Start UTC: ' + m.startedAt + '; end UTC: ' + (m.endedAt ?? 'N/A') + '; elapsed seconds: ' + fmt(m.elapsedSeconds), '',
    '| Workers | Runner | Cycles passed/started | Actions passed/total | Cycle HTTP | Final HTTP | Cycles/min | Speedup | Efficiency | HTTP P50/P95/P99 ms | CPU mean/max % | RSS active max/final MiB |',
    '|---:|---|---|---|---:|---:|---:|---:|---:|---:|---|---|']
  for (const s of m.stages) {
    const w = s.workload
    const cpu = s.monitoring?.metrics.cpu?.phases.active
    const rss = s.monitoring?.metrics.rss?.phases
    lines.push('| ' + [s.workers, s.state, w ? w.cycles.passed + '/' + w.cycles.started : 'N/A',
      w ? w.actions.passed + '/' + w.actions.total : 'N/A', w?.network.total ?? 'N/A',
      w?.finalization.http.total ?? 'N/A', fmt(w?.cyclesPerMinute), fmt(s.speedup), fmt(s.scalingEfficiency, 100),
      [w?.network.latencyMs.p50, w?.network.latencyMs.p95, w?.network.latencyMs.p99].map(v => fmt(v)).join('/'), fmt(cpu?.mean) + '/' + fmt(cpu?.max),
      fmt(rss?.active.max, 1 / 1048576) + '/' + fmt(rss?.cooldown.last, 1 / 1048576)].join(' | ') + ' |')
  }
  lines.push('', '## Sampled server and resource evidence', '',
    '| Workers | Handler mean (ms) | Handler P95 max (ms) | RPS max | Heap active max (MiB) | Goroutines active max/final | DB start/final (MiB) |',
    '|---:|---:|---:|---:|---:|---|---|')
  for (const s of m.stages) {
    const metrics = s.monitoring?.metrics
    const server = s.monitoring?.server
    lines.push('| ' + [s.workers, fmt(server?.meanSeconds?.phases.active.mean, 1000),
      fmt(server?.p95Seconds?.phases.active.max, 1000), fmt(server?.requestsPerSecond?.phases.active.max),
      fmt(metrics?.heap?.phases.active.max, 1 / 1048576),
      fmt(metrics?.goroutines?.phases.active.max) + '/' + fmt(metrics?.goroutines?.phases.cooldown.last),
      fmt(metrics?.db?.phases.warmup.min, 1 / 1048576) + '/' + fmt(metrics?.db?.phases.cooldown.last, 1 / 1048576)].join(' | ') + ' |')
  }
  lines.push('', '## Browser action P95 (ms)', '', '| Action | 1 | 2 | 5 | 10 |', '|---|---:|---:|---:|---:|')
  for (const action of ACTIONS) {
    if (m.stages.some(s => s.workload?.byAction[action])) {
      lines.push('| ' + [action, ...m.stages.map(s => fmt(s.workload?.byAction[action]?.latencyMs.p95))].join(' | ') + ' |')
    }
  }
  lines.push('', 'Observed totals (only stages with readable workload evidence): ' +
    JSON.stringify(m.observedTotals), '', '## Evidence and limitations', '')
  for (const s of m.stages) {
    lines.push('- ' + s.workers + ' workers: ' + (s.issues?.join(', ') || s.state) +
      '; runtime: ' + (s.runtime ? s.runtime.version + ' / ' + s.runtime.gitCommit + ' / ' + s.runtime.startedAt : 'N/A') +
      '; cleanup complete: ' + (s.workload?.cleanup.COMPLETE ?? 'N/A') +
      '; final sessions passed: ' + (s.workload?.finalization.passed ?? 'N/A') +
      '; HTTP status counts (cycle / final): ' + (s.workload ?
        JSON.stringify(s.workload.network.statusCodes) + ' / ' + JSON.stringify(s.workload.finalization.http.statusCodes) : 'N/A') +
      '; without exact status: ' + (s.workload?.network.withoutStatus ?? 'N/A'))
  }
  lines.push('', 'Cycle request/action counts exclude separate finalization. Throughput uses active plus drain, including session finalization. ' +
    'HTTP latency is successful requests only; server timing and resource values are sampled, not exact peaks. ' +
    'Runner PASS records the exit code, not evidence completeness. N/A is absent/unverified, not zero. Efficiency is relative to the one-worker stage, in percent. ' +
    'Even matching conditions cannot verify driver load, proxy/network conditions or background traffic. This is not capacity acceptance.', '')
  return lines.join('\n')
}
async function cli() {
  const [root, id, output, ...extra] = process.argv.slice(2)
  requireValid(root && id && output && !extra.length && basename(output) === id)
  const summary = await summarizeMatrix(root, id)
  requireValid((await lstat(output)).isDirectory())
  const jsonPath = join(output, 'summary.json')
  await writeFile(jsonPath, JSON.stringify(summary, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  try {
    await writeFile(join(output, 'summary.md'), matrixMarkdown(summary), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    await unlink(jsonPath)
    throw error
  }
  process.stdout.write('Matrix summary generated.\n')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  cli().catch(() => {
    process.stderr.write('Matrix summary could not be generated. Check evidence and existing output files.\n')
    process.exitCode = 1
  })
}
