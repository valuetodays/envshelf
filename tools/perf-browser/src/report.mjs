import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { FAILURE_KINDS, NETWORK_LIMIT, NETWORK_GROUPS, NETWORK_METHODS, NETWORK_OUTCOMES } from './network.mjs'
import { STAGES } from './scenario.mjs'

// Never persist arbitrary error strings, even if provided as a code.
const diagnosticCodes = new Set([
  'OK', 'BROWSER_CONTEXT_FAILED', 'BROWSER_LAUNCH_FAILED', 'CLEANUP_FAILED',
  'CLIPBOARD_CLEANUP_FAILED', 'CLIPBOARD_MISMATCH', 'COMPARISON_NOT_MASKED', 'COMPARISON_RESPONSE_MISMATCH',
  'COMPARISON_STATUS_MISMATCH', 'COMPARISON_VALUE_MISMATCH', 'DOWNLOAD_BYTES_MISMATCH', 'EXPORT_BYTES_MISMATCH',
  'HTTP_FAILURE', 'IDENTITY_MISMATCH', 'IMPORT_APPLY_MISMATCH', 'IMPORT_CONTENT_MISMATCH',
  'IMPORT_INPUT_NOT_CLEAR', 'IMPORT_PREVIEW_MISMATCH', 'LOGIN_FAILED', 'LOGIN_PAGE_NOT_FOUND',
  'LOGIN_REJECTED', 'LOGOUT_FAILED', 'LOGOUT_REJECTED', 'MUTATION_REJECTED',
  'NAVIGATION_FAILED', 'OWNERSHIP_MISMATCH', 'PAGE_ERROR', 'PROJECTS_LOAD_FAILED',
  'RATE_LIMITED', 'REQUEST_BLOCKED', 'SESSION_INVALID', 'SIGNOUT_NOT_VERIFIED',
  'TARGET_MISMATCH', 'TOKEN_ACTIVITY_MISMATCH', 'TOKEN_COMMAND_MISMATCH', 'TOKEN_CONFIRMATION_MISMATCH',
  'TOKEN_DETAIL_MISMATCH', 'TOKEN_RECEIPT_MISMATCH', 'TOKEN_RECEIPT_NOT_CLEARED', 'VARIABLE_METADATA_MISMATCH',
  'VARIABLE_NOT_MASKED', 'VARIABLE_VALUE_MISMATCH', 'WORKSPACE_ACTION_FAILED', 'WORKSPACE_FAILED',
])
const diagnosticCode = value => diagnosticCodes.has(value) ? value : 'UNKNOWN'
const statusCodeValid = r => r.statusCode === undefined || (Number.isInteger(r.statusCode) &&
  r.statusCode >= 100 && r.statusCode <= 599 &&
  (r.outcome === 'failed' || r.outcome === Math.floor(r.statusCode / 100) + 'xx'))

const MAX_ACTIONS = 1024
const MAX_ACTIONS_PER_DURATION_CYCLE = 256
const MAX_JOURNAL_BYTES = 1024 * 1024
const actions = new Set([
  'login', 'session_reload', 'logout', 'signed_out_reload',
  'create_project', 'switch_project', 'rename_project', 'delete_project',
  'create_environment', 'switch_environment', 'rename_environment', 'delete_environment',
  'create_variable', 'reveal_variable', 'hide_variable', 'edit_variable_metadata',
  'edit_variable_value', 'copy_variable_value', 'copy_variable_key', 'delete_variable', 'search_variable',
  'preview_import_paste_cancel', 'preview_import_file', 'apply_import_file', 'download_dotenv',
  'copy_dotenv', 'delete_imported_variable', 'create_compare_entry', 'compare_environments',
  'filter_comparison', 'refresh_comparison', 'reveal_comparison', 'hide_comparison',
  'delete_compare_entry', 'create_token', 'view_token', 'revoke_token', 'delete_token', 'query_token_activity',
])
const statusValid = value => value === 'PASS' || value === 'FAIL'
const durationValid = value => Number.isSafeInteger(value) && value >= 0
const utcValid = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value
const idValid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)

export function actionStats(records) {
  const times = records.filter(record => record.status === 'PASS').map(record => record.elapsedMs).sort((a, b) => a - b)
  const percentile = p => times.length ? times[Math.ceil(times.length * p) - 1] : null
  return { total: records.length, passed: times.length, failed: records.length - times.length,
    successRate: records.length ? times.length / records.length : null,
    latencyMs: { samples: times.length, min: times[0] ?? null, max: times.at(-1) ?? null,
      mean: times.length ? times.reduce((a, b) => a + b, 0) / times.length : null,
      p50: percentile(0.50), p95: percentile(0.95), p99: percentile(0.99) } }
}

// Inspect only the exact owned journal after all workers have drained. Never
// replay it, expose its contents, or infer cleanup from a missing final record.
async function cleanup(dir, cycle) {
  let file
  try {
    file = await open(join(dir, 'worker-' + cycle.workerIndex + '-cycle-' + cycle.cycleIndex + '.jsonl'), 'r')
    const buffer = Buffer.alloc(MAX_JOURNAL_BYTES + 1)
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
    if (bytesRead > MAX_JOURNAL_BYTES || (await file.stat()).size !== bytesRead) {
      return { status: 'INVALID' }
    }
    const raw = buffer.subarray(0, bytesRead).toString('utf8')
    if (!raw.endsWith('\n')) {
      return { status: 'UNCERTAIN' }
    }
    const records = raw.trimEnd().split('\n').map(line => JSON.parse(line))
    if (!cycle.runId || records[0]?.event !== 'BEGIN' ||
      records.some(record => !record || record.runId !== cycle.runId) ||
      records.slice(0, -1).some(record => ['COMPLETE', 'RECOVERY_REQUIRED'].includes(record.event))) {
      return { status: 'INVALID' }
    }
    const last = records.at(-1)
    if (last.event === 'COMPLETE' && last.remaining === 0) {
      return { status: 'COMPLETE', remaining: 0 }
    }
    if (last.event === 'RECOVERY_REQUIRED') {
      const kinds = ['projects', 'environments', 'variables', 'tokens']
      if (kinds.every(kind => Array.isArray(last[kind]))) {
        return { status: 'RECOVERY_REQUIRED', knownRemaining: Object.fromEntries(kinds.map(kind => [kind, last[kind].length])) }
      }
      return { status: 'INVALID' }
    }
    return { status: 'UNCERTAIN' }
  } catch (error) {
    return { status: error.code === 'ENOENT' ? 'MISSING' : 'INVALID' }
  } finally {
    await file?.close()
  }
}

export function reportCollector(plan) {
  const durationMode = plan.execution === 'duration'
  const stability = plan.profile === 'stability'
  // Stability runs one fixed scenario; tighter per-cycle evidence budgets keep
  // long runs bounded without changing the general driver limits.
  const cycleActionLimit = stability ? 64 : MAX_ACTIONS_PER_DURATION_CYCLE
  const cycleNetworkLimit = stability ? 192 : NETWORK_LIMIT
  const actionLimit = durationMode ? plan.concurrency * plan.maxCyclesPerWorker * cycleActionLimit : MAX_ACTIONS
  const cycles = new Map()
  const records = []
  const phases = {}
  const network = []
  let networkRejected = 0
  const networkSeen = new Set()
  let dropped = 0
  let unfinished = 0
  let rejected = 0
  function collect(event) {
    if (event.event === 'WORKLOAD_PHASE') {
      if (!['warmup', 'active', 'cooldown'].includes(event.phase) || !utcValid(event.at) || Object.hasOwn(phases, event.phase)) {
        rejected += 1
      } else {
        phases[event.phase] = event.at
      }
      return
    }
    if (event.event === 'NETWORK') {
      const cycle = cycles.get(event.workerIndex + ':' + event.cycleIndex)
      if (!cycle || !cycle.runId || cycle.probeStatus || cycle.status || event.runId !== cycle.runId ||
          networkSeen.has(cycle.runId) || !Array.isArray(event.records) || event.records.length > cycleNetworkLimit ||
          (stability && event.records.length === 0) ||
          !durationValid(event.dropped) || !durationValid(event.unfinished) ||
          event.records.length + event.unfinished > cycleNetworkLimit ||
          !event.records.every(r => r && NETWORK_GROUPS.includes(r.group) && NETWORK_METHODS.includes(r.method) &&
            NETWORK_OUTCOMES.includes(r.outcome) && statusCodeValid(r) &&
            (r.failureKind === undefined || (r.outcome === 'failed' && FAILURE_KINDS.includes(r.failureKind))) &&
            durationValid(r.elapsedMs) &&
            utcValid(r.startedAt) && utcValid(r.endedAt))) {
        networkRejected += 1
        return
      }
      networkSeen.add(cycle.runId)
      dropped += event.dropped
      unfinished += event.unfinished
      for (const r of event.records) {
        network.push({ workerIndex: cycle.workerIndex, cycleIndex: cycle.cycleIndex, runId: cycle.runId,
          ...(r.outcome === 'failed' ? { failureKind: r.failureKind ?? 'other' } : {}),
          group: r.group, method: r.method, outcome: r.outcome, elapsedMs: r.elapsedMs,
          ...(r.statusCode === undefined ? {} : { statusCode: r.statusCode }),
          startedAt: r.startedAt, endedAt: r.endedAt })
      }
      return
    }
    if (!['CYCLE_START', 'START', 'ACTION', 'END', 'CYCLE_END'].includes(event.event)) {
      return
    }
    const { workerIndex, cycleIndex } = event
    if (!Number.isInteger(workerIndex) || workerIndex < 1 || workerIndex > plan.concurrency ||
      !Number.isInteger(cycleIndex) || cycleIndex < 1 || cycleIndex > plan.maxCyclesPerWorker) {
      rejected += 1
      return
    }
    const key = workerIndex + ':' + cycleIndex
    const cycle = cycles.get(key)
    if (event.event === 'CYCLE_START' && !cycle && utcValid(event.at)) {
      cycles.set(key, { workerIndex, cycleIndex, startedAt: event.at, runId: null, actionCount: 0 })
      return
    }
    if (!cycle || cycle.status) {
      rejected += 1
      return
    }
    if (event.event === 'START' && !cycle.runId && idValid(event.runId) &&
      ![...cycles.values()].some(item => item.runId === event.runId)) {
      cycle.runId = event.runId
      return
    }
    if (event.event === 'ACTION' && cycle.runId && !cycle.probeStatus && event.runId === cycle.runId &&
      actions.has(event.action) && event.actionIndex === cycle.actionCount + 1 &&
      statusValid(event.status) && durationValid(event.elapsedMs) && utcValid(event.startedAt) && utcValid(event.endedAt) &&
      (event.stage === undefined && event.stageIndex === undefined ||
        STAGES.includes(event.stage) && Number.isInteger(event.stageIndex) && event.stageIndex >= 1 && event.stageIndex <= 6) &&
      records.length < actionLimit && (!durationMode || cycle.actionCount < cycleActionLimit)) {
      cycle.actionCount += 1
      records.push({ workerIndex, cycleIndex, runId: cycle.runId, actionIndex: event.actionIndex,
        action: event.action, status: event.status, code: diagnosticCode(event.code), startedAt: event.startedAt, endedAt: event.endedAt,
        elapsedMs: event.elapsedMs, ...(event.stage ? { stage: event.stage, stageIndex: event.stageIndex } : {}) })
      return
    }
    if (event.event === 'END' && cycle.runId && !cycle.probeStatus && event.runId === cycle.runId && statusValid(event.status)) {
      cycle.probeStatus = event.status
      cycle.probeCode = diagnosticCode(event.code)
      return
    }
    if (event.event === 'CYCLE_END' && statusValid(event.status) && utcValid(event.at) && durationValid(event.elapsedMs)) {
      Object.assign(cycle, { status: event.status, endedAt: event.at, elapsedMs: event.elapsedMs })
      return
    }
    rejected += 1
  }
  // Called only after the browser has drained. A missing or ambiguous
  // journal, rejected evidence, or failed action prevents further admission.
  async function verifyCycle(dir, { workerIndex, cycleIndex }) {
    const cycle = cycles.get(workerIndex + ':' + cycleIndex)
    if (stability && (networkRejected !== 0 || dropped !== 0 || unfinished !== 0 ||
        !cycle || !networkSeen.has(cycle.runId))) {
      return false
    }
    return rejected === 0 && !!cycle && cycle.probeStatus === 'PASS' && cycle.actionCount > 0 &&
      records.every(record => record.runId !== cycle.runId || record.status === 'PASS') &&
      (await cleanup(dir, cycle)).status === 'COMPLETE'
  }
  async function finish(result, dir, workloadId) {
    const entries = []
    for (const cycle of cycles.values()) {
      entries.push({ ...cycle, cleanup: await cleanup(dir, cycle) })
    }
    const passed = entries.filter(item => item.status === 'PASS')
    const passedRunIds = new Set(passed.map(item => item.runId))
    const complete = rejected === 0 && Object.keys(phases).length === 3 &&
      entries.length === result.started && passed.length === result.passed &&
      entries.filter(item => item.status === 'FAIL').length === result.failed &&
      passed.every(item => item.probeStatus === 'PASS' && item.actionCount > 0 && item.cleanup.status === 'COMPLETE') &&
      records.every(record => !passedRunIds.has(record.runId) || record.status === 'PASS')
    const networkStats = rows => ({
      failureKinds: Object.fromEntries(FAILURE_KINDS.map(kind => [kind, rows.filter(r => r.failureKind === kind).length])),
      outcomes: Object.fromEntries(NETWORK_OUTCOMES.map(outcome => [outcome, rows.filter(r => r.outcome === outcome).length])),
      ...actionStats(rows.map(r => ({ elapsedMs: r.elapsedMs, status: r.outcome === '2xx' ? 'PASS' : 'FAIL' }))),
    })
    return { schemaVersion: 1, workloadId, startedAt: result.startedAt, endedAt: result.endedAt,
      elapsedMs: result.elapsedMs, status: complete ? result.status : 'FAIL',
      reason: complete ? result.reason : 'REPORT_EVIDENCE_INVALID',
      scheduler: { status: result.status, reason: result.reason, started: result.started,
        passed: result.passed, failed: result.failed, peakConcurrency: result.peakConcurrency },
      phases, evidence: { complete, rejected, actionLimit },
      actions: actionStats(records),
      byAction: Object.fromEntries([...new Set(records.map(record => record.action))].sort().map(name =>
        [name, actionStats(records.filter(record => record.action === name))])),
      cleanup: Object.fromEntries(['COMPLETE', 'RECOVERY_REQUIRED', 'MISSING', 'UNCERTAIN', 'INVALID'].map(status =>
        [status, entries.filter(item => item.cleanup.status === status).length])),
      network: { status: networkSeen.size === entries.length && entries.length > 0 && network.length > 0 &&
          dropped === 0 && unfinished === 0 && networkRejected === 0 ? 'COMPLETE' : network.length ? 'PARTIAL' : 'UNAVAILABLE',
        observedCycles: networkSeen.size, expectedCycles: entries.length, dropped, unfinished, rejected: networkRejected,
        perCycleLimit: cycleNetworkLimit, ...networkStats(network),
        byOperation: Object.fromEntries([...new Set(network.map(r => r.method + ' ' + r.group))].sort().map(key =>
          [key, networkStats(network.filter(r => r.method + ' ' + r.group === key))])),
        records: network },
      cycles: entries, actionRecords: records }
  }
  return { collect, verifyCycle, finish }
}
