import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash, randomBytes } from 'node:crypto'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { once } from 'node:events'
import { mkdtemp, rm, readFile, writeFile, mkdir, copyFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { parseConfig, parseSessionConfig } from '../src/config.mjs'
import { probe, probeUsageFixture, probeUsageSchedule, probeLargeUsageFixture, probeLargeUsageSchedule, probeUsageSessionCohort, probeUsageOwnedCohort, probeUsageMeasuredCohort, probeLargeUsageMeasuredCohort, probeU01FixtureCohort } from '../src/probe.mjs'
import { runFixtureWorkload } from '../src/workload.mjs'
import { compileUsagePlan, USAGE_WEIGHTS, usageFixture } from '../src/usage-plan.mjs'
import { usageTaskRoute } from '../src/usage-dispatch.mjs'
import { classifyRequest, USAGE_NETWORK_LIMIT } from '../src/network.mjs'
import { buildUsageCohortReport, buildUsageCohortFailureDiagnostic, buildU01BrowserCohortReport, USAGE_FIXTURE_PROFILES, maintenanceOperations } from '../src/usage-cohort-report.mjs'
import { collectUsagePrometheus, collectUsageCohortPrometheus, prometheusConfig } from '../src/prometheus.mjs'

import { settleU02Metrics, U02_COUNT } from './u02-metrics.mjs'

const docker = promisify(execFile)

async function dockerCommand(args, env) {
  try {
    return await docker('docker', args, { env, timeout: 20000, windowsHide: true })
  } catch {
    throw new Error('DISPOSABLE_DOCKER_FIXTURE_FAILED')
  }
}

// Both cases independently bootstrap and tear down a disposable service.
async function verifyFixture(mode = 'standard') {
  const port = createServer()
  port.listen(0, '127.0.0.1')
  await once(port, 'listening')
  const address = '127.0.0.1:' + port.address().port
  port.close()
  await once(port, 'close')
  const target = 'http://' + address
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-perf-'))
  let child
  const image = process.env.ENVSHELF_PERF_FIXTURE_IMAGE
  const cidfile = join(dir, 'fixture.cid')
  const driverCidfile = join(dir, 'driver.cid')
  const driverIidfile = join(dir, 'driver.iid')
  const driverTag = 'envshelf-perf-ci:' + randomBytes(12).toString('hex')
  try {
    const binary = fileURLToPath(new URL('../../../bin/envshelf' + (process.platform === 'win32' ? '.exe' : ''), import.meta.url))
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('ENVSHELF_')))
    Object.assign(env, {
      ENVSHELF_DATA_DIR: dir,
      ENVSHELF_MASTER_KEY: randomBytes(32).toString('base64'),
      ENVSHELF_LISTEN_ADDR: address,
      ENVSHELF_ORIGIN: target,
      ENVSHELF_USERNAME: 'synthetic-perf',
      ENVSHELF_PASSWORD: 'Aa1$PERF_TEST_LITERAL#' + randomBytes(18).toString('hex'),
    })
    if (mode === 'u02-export') {
      env.ENVSHELF_METRICS_ENABLED = 'true'
    }
    let failed = false
    if (image) {
      assert.ok(process.platform === 'linux' && /^[a-z0-9][a-z0-9._-]*\/envshelf:v-trial-\d{8}-\d{2}$/.test(image),
        'expected an exact published trial image on Linux')
      Object.assign(env, { ENVSHELF_DATA_DIR: '/data', ENVSHELF_LISTEN_ADDR: '0.0.0.0:8080' })
      const keys = ['ENVSHELF_DATA_DIR', 'ENVSHELF_LISTEN_ADDR', 'ENVSHELF_MASTER_KEY',
        'ENVSHELF_ORIGIN', 'ENVSHELF_USERNAME', 'ENVSHELF_PASSWORD']
      if (mode === 'u02-export') {
        keys.push('ENVSHELF_METRICS_ENABLED')
      }
      const healthcheck = mode === 'u02-export' ? ['--no-healthcheck'] : []
      const created = await dockerCommand(['create', '--cidfile', cidfile, '--pull=never', ...healthcheck,
        '--publish', address + ':8080', ...keys.flatMap(key => ['--env', key]), image, 'serve'], env)
      const id = created.stdout.trim()
      assert.match(id, /^[a-f0-9]{64}$/)
      assert.equal((await readFile(cidfile, 'utf8')).trim(), id)
      await dockerCommand(['start', id])
    } else {
      child = spawn(binary, ['serve'], { env, stdio: 'ignore', windowsHide: true })
      child.on('error', () => { failed = true })
    }
    const deadline = Date.now() + 20000
    let ready = false
    // Health checks here only bootstrap the disposable fixture, not the driver.
    while (Date.now() < deadline && !failed && (image || child.exitCode === null)) {
      try {
        const response = await fetch(target + '/healthz', { signal: AbortSignal.timeout(1000) })
        if (response.ok && (await response.json()).status === 'ok') {
          ready = true
          break
        }
      } catch {
        // Wait for the isolated test service.
      }
      await delay(100)
    }
    assert.ok(ready, 'disposable service must be ready')
    const result = await probe(parseConfig(['--target', target, '--channel', 'chrome']))
    assert.equal(result.code, 'OK')
    assert.equal(result.status, 'PASS')
    const events = []
    const sessionConfig = parseSessionConfig(['--target', target, '--channel', 'chrome'], {
      ENVSHELF_PERF_USERNAME: env.ENVSHELF_USERNAME,
      ENVSHELF_PERF_PASSWORD: env.ENVSHELF_PASSWORD,
    })
    const session = await probe(sessionConfig, { session: true, emit: event => events.push(event) })
    assert.equal(session.code, 'OK')
    assert.equal(session.status, 'PASS')
    assert.deepEqual(events.filter(event => event.event === 'ACTION').map(event => [event.action, event.status]),
      [['login', 'PASS'], ['session_reload', 'PASS'], ['logout', 'PASS'], ['signed_out_reload', 'PASS']])
    assert.ok(!JSON.stringify(events).includes(env.ENVSHELF_PASSWORD))
    assert.ok(!JSON.stringify(events).includes(env.ENVSHELF_USERNAME))
    // Fixture-only setup/inspection: leave unrelated objects in the disposable
    // server and prove the browser runner never modifies them.
    const login = await fetch(target + '/api/v1/auth/login', {
      method: 'POST', headers: { Origin: target, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: env.ENVSHELF_USERNAME, password: env.ENVSHELF_PASSWORD }),
    })
    assert.equal(login.status, 200)
    const cookie = login.headers.getSetCookie()[0].split(';')[0]
    const headers = { Origin: target, Cookie: cookie, 'Content-Type': 'application/json' }
    async function fixtureApi(path, method = 'GET', body, expected = method === 'GET' || body !== undefined ? 200 : 204) {
      const response = await fetch(target + '/api/v1/' + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      })
      assert.equal(response.status, expected)
      return response.status === 204 ? undefined : response.json()
    }
    const unrelated = await fixtureApi('folders', 'POST', { name: 'fixture-existing' })
    const existing = await fixtureApi('folders/' + unrelated.id + '/collections', 'POST', { name: 'existing' })
    const existingVariable = await fixtureApi('collections/' + existing.id + '/variables', 'POST', { key: 'EXISTING', value: 'synthetic', remark: '' })
    // An unrelated token must survive the run with identical metadata and grants.
    const seed = await fixtureApi('tokens', 'POST', { name: 'fixture-existing-token', expiresAt: null,
      collectionIds: [existing.id], ipWhitelist: { enabled: false, entries: [] } })
    const baselineTokens = await fixtureApi('tokens?limit=100&offset=0')
    const baselineToken = await fixtureApi('tokens/' + seed.id)
    const baseline = await fixtureApi('folders')
    const baselineEnvs = await fixtureApi('folders/' + unrelated.id + '/collections')
    const baselineVariables = await fixtureApi('collections/' + existing.id + '/variables')
    if (mode !== 'standard') {
      if (mode === 'u02-export') {
        await verifyMachineExport(target, fixtureApi, cookie, unrelated, existing, existingVariable, seed)
      } else if (mode === 'large-schedule') {
        await verifyUsageSchedule(dir, sessionConfig, env, target, 100, { unrelated, existing, existingVariable })
      } else if (['measured-cohort', 'large-measured-cohort', 'u01-measured-cohort', 'u01-serial-measured-cohort'].includes(mode)) {
        const profile = mode === 'u01-serial-measured-cohort' ? 'U01-B' : mode === 'u01-measured-cohort' ? 'U01-C' : null
        await verifyUsageSessionCohort(dir, target, fixtureApi, ['large-measured-cohort', 'u01-serial-measured-cohort'].includes(mode) ? 100 : 10,
          { unrelated, existing, existingVariable }, profile)
      } else {
        assert.equal(mode, 'large-fixture')
        await verifyLargeUsageFixture(dir, sessionConfig, { unrelated, existing, existingVariable, seed }, env)
      }
      // The fixture has a foreign project, environment, variable and token.
      // No change to their identity, metadata, grant or plaintext value.
      assert.deepEqual(await fixtureApi('folders'), baseline)
      assert.deepEqual(await fixtureApi('folders/' + unrelated.id + '/collections'), baselineEnvs)
      assert.deepEqual(await fixtureApi('collections/' + existing.id + '/variables'), baselineVariables)
      assert.deepEqual(await fixtureApi('tokens?limit=100&offset=0'), baselineTokens)
      assert.deepEqual(await fixtureApi('tokens/' + seed.id), baselineToken)
      const unchanged = await fixtureApi('variables/' + existingVariable.id + '/reveal', 'POST', { purpose: 'reveal' })
      assert.ok(unchanged.id === existingVariable.id && unchanged.value === 'synthetic')
      await fixtureApi('auth/logout', 'POST')
      return
    }
    const journalPath = join(dir, 'workspace-run.jsonl')
    const workspaceEvents = []
    const scenario = { seed: 42, paceMs: 5, counts: { variables: 2, transfer: 1, comparison: 1, token_activity: 1 } }
    const workspace = await probe(sessionConfig, { session: true, workspaceJournal: journalPath,
      scenario, emit: event => workspaceEvents.push(event) })
    if (workspace.status !== 'PASS') {
      // Events contain only fixed codes and timings, never UI or secret data.
      console.log(JSON.stringify(workspaceEvents))
    }
    assert.equal(workspace.code, 'OK')
    assert.equal(workspace.status, 'PASS')
    const records = (await readFile(journalPath, 'utf8')).trim().split('\n').map(JSON.parse)
    assert.equal(records.at(-1).event, 'COMPLETE')
    const intents = records.filter(event => event.event === 'INTENT')
    const committed = records.filter(event => event.event === 'COMMITTED')
    assert.equal(intents.filter(event => !event.path.includes('/variables')).length, 18)
    assert.equal(committed.filter(event => !event.path.includes('/variables')).length, 18)
    assert.equal(intents.filter(event => event.path.includes('/variables')).length, 42)
    assert.equal(committed.filter(event => event.path.includes('/variables')).length, 42)
    const stageOrder = ['transfer', 'comparison', 'token_activity', 'variables', 'variables']
    const planEvents = workspaceEvents.filter(event => event.event === 'SCENARIO_PLAN')
    assert.equal(planEvents.length, 1)
    assert.deepEqual(planEvents[0].stages, stageOrder)
    assert.equal(planEvents[0].seed, 42)
    assert.equal(planEvents[0].paceMs, 5)
    const journalPlan = records.filter(event => event.event === 'SCENARIO_PLAN')
    assert.equal(journalPlan.length, 1)
    assert.deepEqual(journalPlan[0].stages, stageOrder)
    assert.equal(journalPlan[0].seed, 42)
    assert.equal(journalPlan[0].paceMs, 5)
    for (const kind of ['STAGE_START', 'STAGE_COMPLETE']) {
      assert.deepEqual(workspaceEvents.filter(event => event.event === kind).map(event => [event.stageIndex, event.stage]),
        stageOrder.map((stage, index) => [index + 1, stage]))
    }
    const actions = workspaceEvents.filter(event => event.event === 'ACTION')
    assert.deepEqual(actions.map(event => event.actionIndex), actions.map((_, index) => index + 1))
    assert.ok(actions.every(event => event.status === 'PASS' && Number.isInteger(event.elapsedMs) && event.elapsedMs >= 0 &&
      Number.isFinite(Date.parse(event.startedAt)) && Number.isFinite(Date.parse(event.endedAt))))
    const variableActions = [
      'create_variable', 'create_variable', 'search_variable', 'reveal_variable', 'hide_variable',
      'edit_variable_metadata', 'reveal_variable', 'hide_variable', 'edit_variable_value',
      'reveal_variable', 'hide_variable', 'copy_variable_key', 'copy_variable_value', 'delete_variable', 'delete_variable',
    ]
    for (const index of [4, 5]) {
      assert.deepEqual(actions.filter(event => event.stageIndex === index).map(event => event.action), variableActions)
    }
    assert.deepEqual(actions.filter(event => event.stage === 'transfer' && event.action.includes('variable')).map(event => event.action),
      ['delete_imported_variable', 'delete_imported_variable'])
    const transferActions = workspaceEvents.filter(event => event.event === 'ACTION' &&
      ['preview_import_paste_cancel', 'preview_import_file', 'apply_import_file', 'download_dotenv', 'copy_dotenv'].includes(event.action))
    assert.deepEqual(transferActions.map(event => event.action), [
      'preview_import_paste_cancel', 'preview_import_file', 'apply_import_file', 'download_dotenv', 'copy_dotenv',
    ])
    assert.ok(transferActions.every(event => event.status === 'PASS'))
    const imported = records.filter(event => event.event === 'IMPORTED_VARIABLES')
    assert.equal(imported.length, 1)
    assert.deepEqual(imported[0].objects.map(item => item.key), ['PERF_IMPORT_A', 'PERF_IMPORT_Z'])
    assert.equal(new Set(imported[0].objects.map(item => item.id)).size, 2)
    const comparisonActions = workspaceEvents.filter(event => event.event === 'ACTION' &&
      ['create_compare_entry', 'compare_environments', 'filter_comparison', 'refresh_comparison',
        'reveal_comparison', 'hide_comparison', 'delete_compare_entry'].includes(event.action))
    assert.deepEqual(comparisonActions.map(event => event.action), [
      ...Array(8).fill('create_compare_entry'), 'compare_environments', 'filter_comparison', 'refresh_comparison',
      'reveal_comparison', 'reveal_comparison', 'hide_comparison', ...Array(8).fill('delete_compare_entry'),
    ])
    assert.ok(comparisonActions.every(event => event.status === 'PASS'))
    assert.equal(committed.filter(event => event.path.endsWith('/compare')).length, 2)
    const tokenActions = workspaceEvents.filter(event => event.event === 'ACTION' &&
      ['create_token', 'view_token', 'revoke_token', 'delete_token', 'query_token_activity'].includes(event.action))
    assert.deepEqual(tokenActions.map(event => [event.action, event.status]), [
      ['create_token', 'PASS'], ['view_token', 'PASS'], ['revoke_token', 'PASS'],
      ['delete_token', 'PASS'], ['query_token_activity', 'PASS'],
    ])
    const tokenWrites = committed.filter(event => event.path.startsWith('/api/v1/tokens'))
    assert.equal(tokenWrites.length, 3)
    assert.deepEqual(tokenWrites.map(event => [event.method, event.object.status, event.object.revision]), [
      ['POST', 'active', 1], ['POST', 'revoked', 2], ['DELETE', 'revoked', 2],
    ])
    assert.equal(new Set(tokenWrites.map(event => event.object.id)).size, 1)
    assert.notEqual(tokenWrites[0].object.id, seed.id)
    assert.deepEqual(await fixtureApi('tokens?limit=100&offset=0'), baselineTokens)
    assert.deepEqual(await fixtureApi('tokens/' + seed.id), baselineToken)
    const evidence = JSON.stringify({ records, workspaceEvents })
    for (const secret of ['synthetic-value-α', 'synthetic-value-β', 'second-line', 'fixture remark', 'updated fixture remark', 'synthetic-中文', 'espt_', 'esat_', 'compare-left-synthetic', 'compare-right-synthetic', 'compare-left-only-synthetic', 'compare-right-only-synthetic', 'compare-equal-synthetic', env.ENVSHELF_PASSWORD]) {
      assert.ok(!evidence.includes(secret), 'plaintext found in evidence')
    }
    assert.deepEqual(await fixtureApi('folders'), baseline)
    assert.deepEqual(await fixtureApi('folders/' + unrelated.id + '/collections'), baselineEnvs)
    assert.deepEqual(await fixtureApi('collections/' + existing.id + '/variables'), baselineVariables)
    const unchanged = await fixtureApi('variables/' + existingVariable.id + '/reveal', 'POST', { purpose: 'reveal' })
    assert.ok(unchanged.id === existingVariable.id && unchanged.value === 'synthetic', 'unrelated value changed')
    // Refuse a second run that would overwrite the old journal.
    const duplicate = await probe(sessionConfig, { session: true, workspaceJournal: journalPath })
    assert.equal(duplicate.status, 'FAIL')
    assert.equal(duplicate.code, 'WORKSPACE_FAILED')
    assert.equal((await readFile(journalPath, 'utf8')).trim().split('\n').length, records.length)
    assert.deepEqual(await fixtureApi('folders'), baseline)
    // Concurrent fixture: independent browser contexts and exact owned journals.
    // Token-only cycles avoid shared host clipboard races.
    const workloadDir = join(dir, 'multi-session-run')
    const workloadEvents = []
    const workload = await runFixtureWorkload(sessionConfig, {
      journalDir: workloadDir,
      options: { concurrency: 2, maxCyclesPerWorker: 1, durationMs: 120000, warmupMs: 5, cooldownMs: 5,
        scenario: { seed: 42, paceMs: 5, counts: { variables: 0, transfer: 0, comparison: 0, token_activity: 1 } } },
      emit: event => workloadEvents.push(event),
    })
    if (workload.status !== 'PASS') {
      console.log(JSON.stringify(workloadEvents))
    }
    assert.deepEqual([workload.status, workload.reason, workload.started, workload.passed, workload.failed, workload.peakConcurrency],
      ['PASS', 'CYCLE_LIMIT', 2, 2, 0, 2])
    const report = JSON.parse(await readFile(join(workloadDir, 'report.json'), 'utf8'))
    assert.equal(report.workloadId, workload.workloadId)
    assert.equal(report.status, 'PASS')
    assert.equal(report.evidence.complete, true)
    assert.equal(report.cleanup.COMPLETE, 2)
    assert.equal(report.actions.total, workloadEvents.filter(event => event.event === 'ACTION').length)
    assert.equal(report.actions.failed, 0)
    assert.equal(report.byAction.login.total, 2)
    assert.equal(report.network.observedCycles, 2)
    assert.ok(report.network.records.length > 0)
    assert.ok(report.network.byOperation['POST auth'].outcomes['2xx'] >= 4)
    assert.ok(report.network.records.every(r => r.elapsedMs >= 0))
    assert.equal(report.byAction.create_token.total, 2)
    assert.ok(report.actions.latencyMs.p50 <= report.actions.latencyMs.p95)
    assert.ok(report.actions.latencyMs.p95 <= report.actions.latencyMs.p99)
    assert.ok(!JSON.stringify(report).includes(env.ENVSHELF_PASSWORD) && !JSON.stringify(report).includes('esat_'))
    const runIds = new Set()
    const tokenIds = new Set()
    const projectIds = new Set()
    for (const index of [1, 2]) {
      const history = (await readFile(join(workloadDir, 'worker-' + index + '-cycle-1.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse)
      assert.equal(history.at(-1).event, 'COMPLETE')
      runIds.add(history[0].runId)
      const tokenHistory = history.filter(event => event.event === 'COMMITTED' && event.path.startsWith('/api/v1/tokens'))
      assert.deepEqual(tokenHistory.map(event => [event.method, event.object.status]), [
        ['POST', 'active'], ['POST', 'revoked'], ['DELETE', 'revoked'],
      ])
      tokenIds.add(tokenHistory[0].object.id)
      const projects = history.filter(event => event.event === 'COMMITTED' && event.method === 'POST' && event.path === '/api/v1/folders')
      assert.equal(projects.length, 2)
      for (const project of projects) {
        projectIds.add(project.object.id)
      }
      assert.ok(!JSON.stringify(history).includes('esat_'))
    }
    assert.equal(runIds.size, 2)
    assert.equal(tokenIds.size, 2)
    assert.equal(projectIds.size, 4)
    assert.ok(!tokenIds.has(seed.id) && !projectIds.has(unrelated.id))
    assert.deepEqual(await fixtureApi('folders'), baseline)
    assert.deepEqual(await fixtureApi('folders/' + unrelated.id + '/collections'), baselineEnvs)
    assert.deepEqual(await fixtureApi('collections/' + existing.id + '/variables'), baselineVariables)
    assert.deepEqual(await fixtureApi('tokens?limit=100&offset=0'), baselineTokens)
    assert.deepEqual(await fixtureApi('tokens/' + seed.id), baselineToken)
    const workloadEvidence = JSON.stringify(workloadEvents)
    assert.ok(!workloadEvidence.includes(env.ENVSHELF_PASSWORD) && !workloadEvidence.includes('esat_'))
    // Duration mode admits repeated serial real-browser cycles. Deliberately
    // hit a small cycle cap before the long deadline: clean cycles are not
    // sufficient to report a completed duration. No owner service is touched.
    const durationDir = join(dir, 'duration-capped-run')
    const repeated = await runFixtureWorkload(sessionConfig, {
      journalDir: durationDir,
      options: { execution: 'duration', concurrency: 1, maxCyclesPerWorker: 2,
        durationMs: 3600000, warmupMs: 0, cooldownMs: 0,
        scenario: { seed: 42, paceMs: 250, counts: { variables: 0, transfer: 0, comparison: 0, token_activity: 1 } } },
    })
    assert.deepEqual([repeated.status, repeated.reason, repeated.started, repeated.passed, repeated.failed, repeated.peakConcurrency],
      ['FAIL', 'CYCLE_LIMIT', 2, 2, 0, 1])
    const repeatedReport = JSON.parse(await readFile(join(durationDir, 'report.json'), 'utf8'))
    assert.equal(repeatedReport.evidence.complete, true)
    assert.equal(repeatedReport.cleanup.COMPLETE, 2)
    assert.equal(repeatedReport.byAction.login.total, 2)
    assert.equal(repeatedReport.byAction.create_token.total, 2)
    assert.equal(repeatedReport.actions.failed, 0)
    assert.equal(new Set(repeatedReport.cycles.map(cycle => cycle.runId)).size, 2)
    assert.ok(!JSON.stringify(repeatedReport).includes(env.ENVSHELF_PASSWORD) && !JSON.stringify(repeatedReport).includes('esat_'))
    assert.deepEqual(await fixtureApi('folders'), baseline)
    assert.deepEqual(await fixtureApi('folders/' + unrelated.id + '/collections'), baselineEnvs)
    assert.deepEqual(await fixtureApi('collections/' + existing.id + '/variables'), baselineVariables)
    assert.deepEqual(await fixtureApi('tokens?limit=100&offset=0'), baselineTokens)
    assert.deepEqual(await fixtureApi('tokens/' + seed.id), baselineToken)

    // Persistent mode keeps one authenticated context across two owned rounds.
    // The early cap still fails duration acceptance, but both journals and the
    // final UI logout must be verified. No changes to production auth limits.
    const persistentDir = join(dir, 'persistent-capped-run')
    const persistent = await runFixtureWorkload(sessionConfig, {
      journalDir: persistentDir,
      options: { execution: 'duration', sessionMode: 'persistent',
        concurrency: 1, maxCyclesPerWorker: 2, durationMs: 3600000, warmupMs: 0, cooldownMs: 0,
        scenario: { seed: 42, paceMs: 250, counts: { variables: 0, transfer: 0, comparison: 0, token_activity: 1 } } },
    })
    assert.deepEqual([persistent.status, persistent.reason, persistent.started, persistent.passed, persistent.failed],
      ['FAIL', 'CYCLE_LIMIT', 2, 2, 0])
    const persistentReport = JSON.parse(await readFile(join(persistentDir, 'report.json'), 'utf8'))
    assert.equal(persistentReport.sessionMode, 'persistent')
    assert.equal(persistentReport.byAction.login.total, 1)
    assert.equal(persistentReport.byAction.create_token.total, 2)
    assert.equal(persistentReport.byAction.logout, undefined)
    assert.equal(persistentReport.cleanup.COMPLETE, 2)
    assert.equal(persistentReport.sessionFinalizations.length, 1)
    assert.equal(persistentReport.sessionFinalizations[0].status, 'PASS')
    assert.deepEqual(persistentReport.sessionFinalizations[0].actions.map(a => a.action),
      ['logout', 'signed_out_reload'])
    assert.ok(persistentReport.sessionFinalizations[0].network.records.some(r =>
      r.group === 'auth' && r.method === 'POST' && r.statusCode === 204))
    assert.ok(!JSON.stringify(persistentReport).includes(env.ENVSHELF_PASSWORD) &&
      !JSON.stringify(persistentReport).includes('esat_'))
    assert.deepEqual(await fixtureApi('folders'), baseline)
    assert.deepEqual(await fixtureApi('tokens?limit=100&offset=0'), baselineTokens)
    assert.deepEqual(await fixtureApi('tokens/' + seed.id), baselineToken)

    // Exercise the actual deployment command against the disposable service,
    // with the same explicit origin confirmation required of an operator.
    const pilotPlan = join(dir, 'pilot.json')
    const pilotDir = join(dir, 'deployment-pilot')
    await writeFile(pilotPlan, JSON.stringify({ concurrency: 1, maxCyclesPerWorker: 1,
      durationMs: 120000, warmupMs: 0, cooldownMs: 0,
      scenario: { seed: 42, paceMs: 0, counts: { variables: 0, transfer: 0, comparison: 1, token_activity: 0 } } }))
    const pilotEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) =>
      !name.toUpperCase().startsWith('ENVSHELF_'))),
      ENVSHELF_PERF_USERNAME: env.ENVSHELF_USERNAME, ENVSHELF_PERF_PASSWORD: env.ENVSHELF_PASSWORD }
    const cli = fileURLToPath(new URL('../src/deployment-cli.mjs', import.meta.url))
    const pilot = await promisify(execFile)(process.execPath, [cli, '--target', target, '--confirm-test-target',
      target, '--channel', 'chrome', '--plan', pilotPlan, '--journal-dir', pilotDir],
      { env: pilotEnv, timeout: 100000, windowsHide: true })
    const pilotReport = JSON.parse(await readFile(join(pilotDir, 'report.json'), 'utf8'))
    assert.equal(pilotReport.status, 'PASS')
    assert.equal(pilotReport.cleanup.COMPLETE, 1)
    assert.equal(pilotReport.byAction.compare_environments.total, 1)
    assert.ok(!pilot.stdout.includes(env.ENVSHELF_PASSWORD) && !pilot.stdout.includes(env.ENVSHELF_USERNAME))
    assert.deepEqual(await fixtureApi('folders'), baseline)
    assert.deepEqual(await fixtureApi('folders/' + unrelated.id + '/collections'), baselineEnvs)
    assert.deepEqual(await fixtureApi('collections/' + existing.id + '/variables'), baselineVariables)
    assert.deepEqual(await fixtureApi('tokens?limit=100&offset=0'), baselineTokens)
    if (image) {
      // Build only the independent driver image on the Linux published-fixture path.
      const context = fileURLToPath(new URL('../', import.meta.url))
      await promisify(execFile)('docker', ['build', '--iidfile', driverIidfile, '-t', driverTag, context],
        { timeout: 360000, maxBuffer: 4 * 1024 * 1024, windowsHide: true })
      assert.match((await readFile(driverIidfile, 'utf8')).trim(), /^sha256:[a-f0-9]{64}$/)
      const output = join(dir, 'container-evidence')
      await mkdir(output, { mode: 0o700 })
      const uid = process.getuid()
      const gid = process.getgid()
      assert.ok(uid > 0, 'non-root hosted driver test required')
      const example = fileURLToPath(new URL('../pilot.example.json', import.meta.url))
      const driverImage = (await readFile(driverIidfile, 'utf8')).trim()
      const driverEnvFile = join(dir, 'driver.env')
      await writeFile(driverEnvFile, [
        'ENVSHELF_PERF_TARGET=' + target,
        'ENVSHELF_PERF_CONFIRM_TEST_TARGET=' + target,
        'ENVSHELF_PERF_USERNAME=' + env.ENVSHELF_USERNAME,
        'ENVSHELF_PERF_PASSWORD=' + env.ENVSHELF_PASSWORD,
      ].join('\n') + '\n', { mode: 0o600 })
      // Host networking is CI-only because its disposable fixture listens on loopback.
      // Only the plan and a fresh report directory are mounted; never the server data.
      const created = await dockerCommand(['create', '--cidfile', driverCidfile, '--init', '--network', 'host',
        '--user', uid + ':' + gid, '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
        '--tmpfs', '/tmp:rw,nosuid,nodev,size=512m', '--shm-size', '256m',
        '--mount', 'type=bind,src=' + example + ',dst=/config/pilot.json,readonly',
        '--mount', 'type=bind,src=' + output + ',dst=/reports',
        '--env-file', driverEnvFile, driverImage,
        '--plan', '/config/pilot.json', '--journal-dir', '/reports/run'], pilotEnv)
      const driverId = created.stdout.trim()
      assert.match(driverId, /^[a-f0-9]{64}$/)
      assert.equal((await readFile(driverCidfile, 'utf8')).trim(), driverId)
      const containerRun = await promisify(execFile)('docker', ['start', '-a', driverId],
        { timeout: 120000, maxBuffer: 4 * 1024 * 1024, windowsHide: true })
      const containerReport = JSON.parse(await readFile(join(output, 'run', 'report.json'), 'utf8'))
      assert.equal(containerReport.status, 'PASS')
      assert.equal(containerReport.cleanup.COMPLETE, 1)
      for (const action of ['login', 'create_variable', 'apply_import_file', 'compare_environments', 'create_token']) {
        assert.ok(containerReport.byAction[action].passed > 0)
      }
      assert.ok(!containerRun.stdout.includes(env.ENVSHELF_PASSWORD) &&
        !containerRun.stdout.includes(env.ENVSHELF_USERNAME))
      assert.deepEqual(await fixtureApi('folders'), baseline)
      assert.deepEqual(await fixtureApi('folders/' + unrelated.id + '/collections'), baselineEnvs)
      assert.deepEqual(await fixtureApi('collections/' + existing.id + '/variables'), baselineVariables)
      assert.deepEqual(await fixtureApi('tokens?limit=100&offset=0'), baselineTokens)
      assert.deepEqual(await fixtureApi('tokens/' + seed.id), baselineToken)

      // Independently exercise the checked-in Compose entry point in a private
      // project directory. Reuse the exact driver image built above; only the
      // disposable CI loopback target needs host networking.
      const composeRoot = join(dir, 'compose')
      const composeDir = join(composeRoot, 'tools', 'perf-browser')
      const composeOutput = join(composeRoot, 'local-reports', 'perf-browser')
      await mkdir(composeDir, { recursive: true, mode: 0o700 })
      await mkdir(composeOutput, { recursive: true, mode: 0o700 })
      const composeFile = join(composeDir, 'docker-compose.yml')
      const overrideFile = join(composeDir, 'ci.override.yml')
      await copyFile(fileURLToPath(new URL('../docker-compose.yml', import.meta.url)), composeFile)
      await copyFile(driverEnvFile, join(composeDir, '.env.perf'))
      // The full pilot already ran above. Use a one-second admission
      // window for concurrent duration-mode Compose CI; both admitted comparison cycles
      // must drain beyond that window and return a successful duration result.
      await writeFile(join(composeDir, 'duration-ci.json'), JSON.stringify({
        execution: 'duration', concurrency: 2, maxCyclesPerWorker: 120,
        durationMs: 1000, warmupMs: 0, cooldownMs: 0,
        scenario: { seed: 42, paceMs: 250, counts: { variables: 0, transfer: 0, comparison: 1, token_activity: 0 } },
      }))
      await writeFile(overrideFile, 'services:\n  envshelf-perf:\n    image: ' + driverTag +
        '\n    build: !reset null\n    pull_policy: never\n    network_mode: host\n', { mode: 0o600 })
      const project = 'envshelf-perf-ci-' + randomBytes(12).toString('hex')
      const composeArgs = ['compose', '--project-name', project, '-f', composeFile, '-f', overrideFile]
      const composeEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) =>
        !/^(COMPOSE_|PERF_|ENVSHELF_)/i.test(name))),
        PERF_UID: String(uid), PERF_GID: String(gid), PERF_RUN_ID: 'compose-run', PERF_PLAN_FILE: 'duration-ci.json' }
      try {
        await dockerCommand([...composeArgs, 'config', '--quiet'], composeEnv)
        const composeRun = await promisify(execFile)('docker',
          [...composeArgs, 'run', '--rm', '--no-deps', '-T', 'envshelf-perf'],
          { env: composeEnv, timeout: 120000, maxBuffer: 4 * 1024 * 1024, windowsHide: true })
        const composeReport = JSON.parse(await readFile(join(composeOutput, 'compose-run', 'report.json'), 'utf8'))
        assert.equal(composeReport.status, 'PASS')
        assert.equal(composeReport.reason, 'DURATION_LIMIT')
        assert.equal(composeReport.scheduler.started, 2)
        assert.equal(composeReport.scheduler.peakConcurrency, 2)
        assert.equal(new Set(composeReport.cycles.map(cycle => cycle.runId)).size, 2)
        assert.equal(composeReport.evidence.complete, true)
        assert.equal(composeReport.cleanup.COMPLETE, 2)
        assert.equal(composeReport.byAction.compare_environments.total, 2)
        assert.ok(!composeRun.stdout.includes(env.ENVSHELF_PASSWORD) &&
          !composeRun.stdout.includes(env.ENVSHELF_USERNAME))
        assert.deepEqual(await fixtureApi('folders'), baseline)
        assert.deepEqual(await fixtureApi('folders/' + unrelated.id + '/collections'), baselineEnvs)
        assert.deepEqual(await fixtureApi('collections/' + existing.id + '/variables'), baselineVariables)
        assert.deepEqual(await fixtureApi('tokens?limit=100&offset=0'), baselineTokens)
        assert.deepEqual(await fixtureApi('tokens/' + seed.id), baselineToken)
      } finally {
        // Only the unique disposable Compose project is eligible for cleanup.
        await dockerCommand([...composeArgs, 'down', '--remove-orphans'], composeEnv)
      }
    }
    // Usage-frequency fixture: all four environments exist simultaneously.
    // This is a bounded correctness check, not the measured usage workload.
    const usageJournal = join(dir, 'usage-fixture.jsonl')
    const usageEvents = []
    const usage = await probeUsageFixture(sessionConfig, { workspaceJournal: usageJournal, emit: event => usageEvents.push(event) })
    if (usage.status !== 'PASS') {
      console.log(JSON.stringify(usageEvents.filter(event => event.event !== 'NETWORK')))
    }
    assert.deepEqual([usage.status, usage.code], ['PASS', 'OK'])
    const usageRecords = (await readFile(usageJournal, 'utf8')).trim().split('\n').map(JSON.parse)
    assert.ok(usageRecords.every(record => record.runId === usage.runId))
    const fixtureReady = usageRecords.findIndex(record => record.event === 'USAGE_FIXTURE_READY')
    const fixtureRevisited = usageRecords.findIndex(record => record.event === 'USAGE_FIXTURE_REVISITED')
    assert.ok(fixtureReady > 0 && fixtureRevisited > fixtureReady)
    assert.equal(usageRecords[fixtureReady].variables, 40)
    assert.equal(usageRecords[fixtureReady].projects, 2)
    assert.equal(usageRecords[fixtureReady].environments, 4)
    const created = usageRecords.slice(0, fixtureReady).filter(record => record.event === 'COMMITTED' && record.method === 'POST')
    const projects = created.filter(record => record.path === '/api/v1/folders')
    const environments = created.filter(record => /^\/api\/v1\/folders\/\d+\/collections$/.test(record.path))
    const variables = created.filter(record => /^\/api\/v1\/collections\/\d+\/variables$/.test(record.path))
    assert.deepEqual([projects.length, environments.length, variables.length], [2, 4, 40])
    assert.equal(new Set(projects.map(record => record.object.id)).size, 2)
    assert.equal(new Set(environments.map(record => record.object.id)).size, 4)
    assert.equal(new Set(variables.map(record => record.object.id)).size, 40)
    assert.ok(!projects.some(record => record.object.id === unrelated.id))
    assert.ok(!environments.some(record => record.object.id === existing.id))
    assert.ok(!variables.some(record => record.object.id === existingVariable.id))
    for (const project of projects) {
      const children = environments.filter(record => record.object.folderId === project.object.id)
      assert.equal(children.length, 2)
      for (const child of children) {
        assert.equal(variables.filter(record => record.object.collectionId === child.object.id).length, 10)
      }
    }
    const verified = usageRecords.slice(fixtureReady, fixtureRevisited)
      .filter(record => record.event === 'COMMITTED' && record.path.endsWith('/reveal'))
    assert.deepEqual(verified.map(record => record.object.id).sort((a, b) => a - b),
      variables.map(record => record.object.id).sort((a, b) => a - b))
    const commonVerified = usageRecords.findIndex(record => record.event === 'USAGE_COMMON_PATH_VERIFIED')
    assert.ok(commonVerified > fixtureRevisited)
    assert.deepEqual([usageRecords[commonVerified].browsed, usageRecords[commonVerified].searched,
      usageRecords[commonVerified].copiedKeys, usageRecords[commonVerified].copiedValues], [4, 4, 4, 4])
    const commonCommits = usageRecords.slice(fixtureRevisited, commonVerified).filter(record => record.event === 'COMMITTED')
    assert.equal(commonCommits.length, 4)
    assert.ok(commonCommits.every(record => record.method === 'POST' && record.path === '/api/v1/variables/' + record.object.id + '/reveal'))
    const expectedCopied = environments.map(record => variables.find(variable =>
      variable.object.collectionId === record.object.id && variable.object.key === 'PERF_USAGE_0000').object.id)
    assert.deepEqual(commonCommits.map(record => record.object.id).sort((a, b) => a - b),
      expectedCopied.sort((a, b) => a - b))
    const commonIntents = usageRecords.slice(fixtureRevisited, commonVerified).filter(record => record.event === 'INTENT')
    assert.equal(commonIntents.length, 4)
    assert.ok(commonIntents.every(record => record.method === 'POST' &&
      JSON.stringify(record.body) === JSON.stringify({ purpose: 'copy' })))
    assert.deepEqual(commonIntents.map(record => record.path).sort(), commonCommits.map(record => record.path).sort())
    const bulkVerified = usageRecords.findIndex(record => record.event === 'USAGE_BULK_PATH_VERIFIED')
    assert.ok(bulkVerified > commonVerified)
    assert.deepEqual([usageRecords[bulkVerified].downloaded, usageRecords[bulkVerified].copied,
      usageRecords[bulkVerified].compared, usageRecords[bulkVerified].filtered], [4, 4, 2, 2])
    const bulkRecords = usageRecords.slice(commonVerified, bulkVerified)
    const exported = bulkRecords.filter(record => record.event === 'USAGE_EXPORT_VERIFIED')
    assert.equal(exported.length, 8)
    for (const kind of ['download', 'copy_all']) {
      assert.deepEqual(exported.filter(record => record.kind === kind).map(record => record.collectionId).sort((a, b) => a - b),
        environments.map(record => record.object.id).sort((a, b) => a - b))
    }
    const compareIntents = bulkRecords.filter(record => record.event === 'INTENT')
    const compareCommits = bulkRecords.filter(record => record.event === 'COMMITTED')
    assert.equal(compareIntents.length, 2)
    assert.equal(compareCommits.length, 2)
    for (const { object: project } of projects) {
      const children = environments.filter(record => record.object.folderId === project.id).map(record => record.object.id)
      const path = '/api/v1/folders/' + project.id + '/compare'
      const intent = compareIntents.find(record => record.path === path)
      const commit = compareCommits.find(record => record.path === path)
      assert.equal(intent.method, 'POST')
      assert.equal(commit.method, 'POST')
      assert.deepEqual(intent.body, { ids: children })
      assert.deepEqual(commit.object.environments, children)
      assert.equal(commit.object.id, project.id)
      assert.equal(commit.object.keys.length, 13)
    }
    const writeVerified = usageRecords.findIndex(record => record.event === 'USAGE_WRITE_PATH_VERIFIED')
    assert.ok(writeVerified > bulkVerified)
    const write = usageRecords[writeVerified]
    const writeEnv = environments[0].object.id
    assert.equal(write.collectionId, writeEnv)
    assert.equal(write.retained, 10)
    const writeRecords = usageRecords.slice(bulkVerified, writeVerified)
    const writeCommits = writeRecords.filter(record => record.event === 'COMMITTED')
    const writeIntents = writeRecords.filter(record => record.event === 'INTENT')
    assert.equal(writeCommits.length, 23)
    assert.equal(writeIntents.length, 23)
    assert.deepEqual(writeIntents.map(record => [record.method, record.path]), writeCommits.map(record => [record.method, record.path]))
    const collectionPath = '/api/v1/collections/' + writeEnv
    const temporaryCreate = writeCommits.filter(record => record.path === collectionPath + '/variables')
    assert.equal(temporaryCreate.length, 1)
    assert.deepEqual(temporaryCreate[0].object, { id: write.temporaryId, key: 'PERF_USAGE_TEMP', collectionId: writeEnv })
    const patches = writeCommits.filter(record => record.method === 'PATCH')
    assert.equal(patches.length, 2)
    assert.ok(patches.every(record => record.path === '/api/v1/variables/' + write.temporaryId &&
      record.object.id === write.temporaryId && record.object.key === 'PERF_USAGE_TEMP_EDITED'))
    const importRecords = writeRecords.filter(record => record.event === 'IMPORTED_VARIABLES')
    assert.equal(importRecords.length, 1)
    assert.equal(importRecords[0].collectionId, writeEnv)
    assert.deepEqual(importRecords[0].objects.map(item => item.key), ['PERF_IMPORT_A', 'PERF_IMPORT_Z'])
    assert.deepEqual(importRecords[0].objects.map(item => item.id), write.importedIds)
    assert.equal(new Set([write.temporaryId, ...write.importedIds]).size, 3)
    assert.ok(variables.every(record => ![write.temporaryId, ...write.importedIds].includes(record.object.id)))
    assert.equal(writeCommits.filter(record => record.path === collectionPath + '/import/preview').length, 2)
    assert.equal(writeCommits.filter(record => record.path === collectionPath + '/import/apply').length, 1)
    const importIntents = writeIntents.filter(record => record.path.startsWith(collectionPath + '/import/'))
    assert.equal(importIntents.length, 3)
    assert.ok(importIntents.every(record => record.method === 'POST' && record.contentProvided === true &&
      record.body.mode === 'merge_overwrite' && Object.keys(record.body).length === 1 &&
      Boolean(record.previewTokenProvided) === record.path.endsWith('/apply')))
    const patchIntents = writeIntents.filter(record => record.method === 'PATCH')
    assert.deepEqual(patchIntents.map(record => record.body), [{ key: 'PERF_USAGE_TEMP_EDITED' }, {}])
    assert.equal(patchIntents[0].remarkProvided, true)
    assert.equal(patchIntents[1].valueProvided, true)
    const deletedWrites = writeCommits.filter(record => record.path === collectionPath + '/variables/bulk-delete')
    assert.deepEqual(deletedWrites.map(record => record.object.id), [write.temporaryId, ...write.importedIds])
    const revealedWrites = writeIntents.filter(record => record.path.endsWith('/reveal'))
    const retained = variables.filter(record => record.object.collectionId === writeEnv).map(record => record.object.id)
    assert.deepEqual(revealedWrites.map(record => [record.path, record.body.purpose]), [
      ['/api/v1/variables/' + write.temporaryId + '/reveal', 'edit'],
      ...[write.temporaryId, ...write.importedIds, ...retained].map(id => ['/api/v1/variables/' + id + '/reveal', 'reveal']),
    ])
    const routerVerified = usageRecords.findIndex(record => record.event === 'USAGE_ROUTER_SAMPLE_VERIFIED')
    assert.ok(routerVerified > writeVerified)
    const routerRecords = usageRecords.slice(writeVerified, routerVerified)
    const routed = routerRecords.filter(record => record.event === 'USAGE_ROUTER_TASK_VERIFIED')
    assert.equal(usageRecords[routerVerified].tasks, 12)
    assert.deepEqual(routed.map(record => record.route), ['browse', 'browse', 'search', 'search', 'revealHide', 'copyKey',
      'copyValue', 'download', 'copyAll', 'compare', 'write', 'importAdditive'])
    assert.equal(new Set(routed.map(record => record.index)).size, 12)
    assert.ok(routed.every(record => record.worker === 1 && record.block === 1 && record.index >= 1 && record.index <= 100))
    const routerIntents = routerRecords.filter(record => record.event === 'INTENT')
    const routerCommits = routerRecords.filter(record => record.event === 'COMMITTED')
    assert.equal(routerIntents.length, 26)
    assert.deepEqual(routerIntents.map(record => [record.method, record.path]), routerCommits.map(record => [record.method, record.path]))
    // The second browse switches to the second Project's first Environment.
    const routerEnv = environments[2].object.id
    const routerProject = projects[1].object.id
    const routerCollectionPath = '/api/v1/collections/' + routerEnv
    const routerCreated = routerCommits.filter(record => record.path === routerCollectionPath + '/variables')
    assert.equal(routerCreated.length, 1)
    const routerImported = routerRecords.filter(record => record.event === 'IMPORTED_VARIABLES')
    assert.equal(routerImported.length, 1)
    assert.equal(routerImported[0].collectionId, routerEnv)
    const routerIds = [routerCreated[0].object.id, ...routerImported[0].objects.map(item => item.id)]
    assert.equal(new Set(routerIds).size, 3)
    assert.ok(routerIds.every(id => ![...variables.map(record => record.object.id), write.temporaryId, ...write.importedIds].includes(id)))
    assert.deepEqual(routerCommits.filter(record => record.path === routerCollectionPath + '/variables/bulk-delete')
      .map(record => record.object.id), routerIds)
    assert.equal(routerCommits.filter(record => record.path === '/api/v1/folders/' + routerProject + '/compare').length, 1)
    assert.equal(routerCommits.filter(record => record.path === routerCollectionPath + '/import/apply').length, 1)
    const removed = usageRecords.slice(routerVerified).filter(record => record.event === 'COMMITTED')
    assert.equal(removed.length, 46)
    for (const [original, deleted] of [
      [variables, removed.filter(record => record.path.endsWith('/bulk-delete'))],
      [environments, removed.filter(record => record.method === 'DELETE' && record.path.startsWith('/api/v1/collections/'))],
      [projects, removed.filter(record => record.method === 'DELETE' && record.path.startsWith('/api/v1/folders/'))],
    ]) {
      assert.deepEqual(original.map(record => record.object.id).sort((a, b) => a - b),
        deleted.map(record => record.object.id).sort((a, b) => a - b))
    }
    assert.deepEqual([usageRecords.at(-1).event, usageRecords.at(-1).remaining], ['COMPLETE', 0])
    const usageActions = usageEvents.filter(event => event.event === 'ACTION')
    assert.ok(usageActions.every(event => event.status === 'PASS'))
    assert.equal(usageActions.filter(event => event.fixturePhase === 'prepare' && event.action === 'usage_create_variable').length, 40)
    assert.equal(usageActions.filter(event => event.fixturePhase === 'revisit' && event.action === 'usage_verify_value').length, 40)
    for (const name of ['usage_browse', 'usage_search', 'usage_copy_key', 'usage_copy_value']) {
      assert.equal(usageActions.filter(event => event.fixturePhase === 'common_path' && event.action === name).length, 4)
    }
    for (const [name, count] of [['usage_download_dotenv', 4], ['usage_copy_dotenv', 4],
      ['usage_compare', 2], ['usage_filter_comparison', 2]]) {
      assert.equal(usageActions.filter(event => event.fixturePhase === 'bulk_path' && event.action === name).length, count)
    }
    for (const [name, count] of [['usage_search_project', 2], ['usage_write_create', 1], ['usage_write_metadata', 1],
      ['usage_write_value', 1], ['usage_write_verify', 1], ['usage_write_delete', 1], ['usage_import_preview_cancel', 1],
      ['usage_import_preview_file', 1], ['usage_import_apply', 1], ['usage_import_verify', 2],
      ['usage_import_delete', 2], ['usage_baseline_verify', 10]]) {
      assert.equal(usageActions.filter(event => event.fixturePhase === 'write_path' && event.action === name).length, count)
    }
    for (const [name, count] of [['usage_browse', 2], ['usage_search', 1], ['usage_search_project', 1],
      ['usage_verify_value', 1], ['usage_copy_key', 1], ['usage_copy_value', 1],
      ['usage_download_dotenv', 1], ['usage_copy_dotenv', 1], ['usage_compare', 1], ['usage_filter_comparison', 1],
      ['usage_write_create', 1], ['usage_write_metadata', 1], ['usage_write_value', 1], ['usage_write_verify', 1],
      ['usage_write_delete', 1], ['usage_import_preview_cancel', 1], ['usage_import_preview_file', 1], ['usage_import_apply', 1],
      ['usage_import_verify', 2], ['usage_import_delete', 2], ['usage_baseline_verify', 10]]) {
      assert.equal(usageActions.filter(event => event.fixturePhase === 'router_sample' && event.action === name).length, count)
    }
    assert.equal(usageActions.filter(event => event.fixturePhase === 'cleanup' && event.action === 'usage_delete_variable').length, 40)
    assert.deepEqual(usageActions.filter(event => event.fixturePhase === undefined).map(event => event.action),
      ['login', 'session_reload', 'logout', 'signed_out_reload'])
    assert.ok(!JSON.stringify({ usageRecords, usageEvents }).includes('synthetic-1-'))
    assert.ok(!JSON.stringify({ usageRecords, usageEvents }).includes('synthetic-2-'))
    assert.ok(!JSON.stringify({ usageRecords, usageEvents }).includes('synthetic-write-'))
    assert.ok(!JSON.stringify({ usageRecords, usageEvents }).includes('synthetic-中文'))
    assert.ok(!JSON.stringify({ usageRecords, usageEvents }).includes(env.ENVSHELF_PASSWORD))
    assert.deepEqual(await fixtureApi('folders'), baseline)
    assert.deepEqual(await fixtureApi('folders/' + unrelated.id + '/collections'), baselineEnvs)
    assert.deepEqual(await fixtureApi('collections/' + existing.id + '/variables'), baselineVariables)
    assert.deepEqual(await fixtureApi('tokens?limit=100&offset=0'), baselineTokens)
    assert.deepEqual(await fixtureApi('tokens/' + seed.id), baselineToken)
    const usageUnchanged = await fixtureApi('variables/' + existingVariable.id + '/reveal', 'POST', { purpose: 'reveal' })
    assert.ok(usageUnchanged.id === existingVariable.id && usageUnchanged.value === 'synthetic')
    await verifyUsageSchedule(dir, sessionConfig, env, target, 10, { unrelated, existing, existingVariable })
    assert.deepEqual(await fixtureApi('folders'), baseline)
    assert.deepEqual(await fixtureApi('folders/' + unrelated.id + '/collections'), baselineEnvs)
    assert.deepEqual(await fixtureApi('collections/' + existing.id + '/variables'), baselineVariables)
    assert.deepEqual(await fixtureApi('tokens?limit=100&offset=0'), baselineTokens)
    assert.deepEqual(await fixtureApi('tokens/' + seed.id), baselineToken)
    const scheduledUnchanged = await fixtureApi('variables/' + existingVariable.id + '/reveal', 'POST', { purpose: 'reveal' })
    assert.ok(scheduledUnchanged.id === existingVariable.id && scheduledUnchanged.value === 'synthetic')
    await verifyUsageSessionCohort(dir, target, fixtureApi)
    const cohortUnchanged = await fixtureApi('variables/' + existingVariable.id + '/reveal', 'POST', { purpose: 'reveal' })
    assert.ok(cohortUnchanged.id === existingVariable.id && cohortUnchanged.value === 'synthetic')
    assert.deepEqual(await fixtureApi('folders'), baseline)
    assert.deepEqual(await fixtureApi('folders/' + unrelated.id + '/collections'), baselineEnvs)
    assert.deepEqual(await fixtureApi('collections/' + existing.id + '/variables'), baselineVariables)
    assert.deepEqual(await fixtureApi('tokens?limit=100&offset=0'), baselineTokens)
    assert.deepEqual(await fixtureApi('tokens/' + seed.id), baselineToken)
    await fixtureApi('auth/logout', 'POST')

  } finally {
    if (child && child.pid && child.exitCode === null && child.signalCode === null) {
      const ended = once(child, 'exit')
      child.kill()
      await ended
    }
    try {
      if (image) {
        let id
        try {
          id = (await readFile(cidfile, 'utf8')).trim()
        } catch (error) {
          if (error.code !== 'ENOENT') {
            throw error
          }
        }
        if (id) {
          assert.match(id, /^[a-f0-9]{64}$/)
          await dockerCommand(['rm', '-f', '-v', id])
        }
      }
    } finally {
      try {
        if (image) {
          let driverId
          try {
            driverId = (await readFile(driverCidfile, 'utf8')).trim()
          } catch (error) {
            if (error.code !== 'ENOENT') {
              throw error
            }
          }
          if (driverId) {
            assert.match(driverId, /^[a-f0-9]{64}$/)
            await dockerCommand(['rm', '-f', '-v', driverId])
          }
        }
      } finally {
        try {
          if (image) {
            let driverImage
            try {
              driverImage = (await readFile(driverIidfile, 'utf8')).trim()
            } catch (error) {
              if (error.code !== 'ENOENT') {
                throw error
              }
            }
            if (driverImage) {
              assert.match(driverImage, /^sha256:[a-f0-9]{64}$/)
              await dockerCommand(['image', 'rm', driverTag])
            }
          }
        } finally {
          await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
        }
      }
    }
  }
}


// Fixture administration is outside the browser preflight. Only exact user
// IDs created by this disposable test are deleted; failure destroys the
// disposable service through the existing outer fixture finalizer.

// Small fixed-count machine-read experiment; no browser actions or fixture
// setup/cleanup in the timed intervals, no externally configurable target.
async function verifyMachineExport(target, fixtureApi, cookie, unrelated, existing, existingVariable, seed) {
  assert.equal(new URL(target).hostname, '127.0.0.1')
  const folder = await fixtureApi('folders', 'POST', { name: 'fixture-u02-export' })
  assert.ok(Number.isSafeInteger(folder.id) && folder.id > 0 && folder.id !== unrelated.id)
  const ids = new Set([existing.id])
  const tokenIds = new Set([seed.id])
  const variableIds = new Set([existingVariable.id])
  const metricNames = ['process_cpu_seconds_total', 'process_resident_memory_bytes',
    'go_memstats_heap_alloc_bytes', 'envshelf_db_size_bytes', 'envshelf_db_wal_size_bytes',
    'envshelf_http_request_duration_seconds_count', 'envshelf_http_requests_in_flight']
  async function scrape() {
    const response = await fetch(target + '/metrics', { redirect: 'error', signal: AbortSignal.timeout(10000) })
    assert.equal(response.status, 200)
    const rows = (await response.text()).split('\n')
    const result = {}
    for (const name of metricNames) {
      const matches = rows.filter(line => line.startsWith(name + ' '))
      assert.ok(matches.length <= 1)
      const value = matches.length === 1 ? Number(matches[0].slice(name.length + 1)) : null
      assert.ok(value === null || (Number.isFinite(value) && value >= 0))
      result[name] = value
    }
    return result
  }
  async function exportBytes(id, auth, expected, status = 200) {
    const response = await fetch(target + '/api/v1/collections/' + id + '/export', {
      headers: auth, redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    assert.equal(response.status, status)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const bytes = Buffer.from(await response.arrayBuffer())
    if (status === 200) {
      assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8')
      assert.equal(response.headers.get('content-disposition'), 'attachment; filename="collection-' + id + '.env"')
      assert.equal(response.headers.get('content-length'), String(expected.length))
      assert.ok(bytes.equals(expected), 'unexpected export bytes')
    } else {
      assert.equal(response.headers.get('content-disposition'), null)
      assert.ok(!bytes.toString().includes('u02-value-'), 'export failure disclosed value')
    }
  }
  async function apply(id, content) {
    const path = 'collections/' + id + '/import/'
    const preview = await fixtureApi(path + 'preview', 'POST', { mode: 'replace_all', content })
    assert.ok(typeof preview.previewToken === 'string' && preview.previewToken.length > 0)
    await fixtureApi(path + 'apply', 'POST', { mode: 'replace_all', content, previewToken: preview.previewToken })
  }
  for (const size of [10, 100, 1000]) {
    const collection = await fixtureApi('folders/' + folder.id + '/collections', 'POST', { name: 'u02-' + size })
    assert.ok(Number.isSafeInteger(collection.id) && collection.id > 0 && !ids.has(collection.id))
    ids.add(collection.id)
    const content = Array.from({ length: size }, (_, i) =>
      'U02_' + String(i).padStart(4, '0') + '=u02-value-' + String(i).padStart(4, '0') + '\n').join('')
    const expected = Buffer.from(content)
    await apply(collection.id, content)
    const variablePath = 'collections/' + collection.id + '/variables'
    const variables = await fixtureApi(variablePath)
    assert.equal(variables.length, size)
    assert.deepEqual(variables.map(row => row.key).sort(), Array.from({ length: size }, (_, i) => 'U02_' + String(i).padStart(4, '0')))
    for (const row of variables) {
      assert.ok(Number.isSafeInteger(row.id) && row.id > 0 && !variableIds.has(row.id))
      variableIds.add(row.id)
    }
    const token = await fixtureApi('tokens', 'POST', { name: 'fixture-u02-' + size, expiresAt: null,
      collectionIds: [collection.id], ipWhitelist: { enabled: false, entries: [] } })
    assert.ok(Number.isSafeInteger(token.id) && token.id > 0 && !tokenIds.has(token.id))
    assert.ok(typeof token.token === 'string' && token.token.length > 0 && token.revision === 1)
    tokenIds.add(token.id)
    const bearer = { Authorization: 'Bearer ' + token.token }
    const session = { Cookie: cookie, Origin: target }
    await exportBytes(collection.id, session, expected)
    await exportBytes(existing.id, bearer, null, 403)
    for (const workers of [1, 5]) {
      const requests = 50
      // Exactly one warmup per worker; exclude it from measured counts.
      const baseline = await settleU02Metrics(scrape)
      const warmup = await Promise.allSettled(Array.from({ length: workers }, () => exportBytes(collection.id, bearer, expected)))
      assert.ok(warmup.every(row => row.status === 'fulfilled'), 'export warmup failed')
      const before = await settleU02Metrics(scrape, baseline[U02_COUNT] + workers)
      const start = performance.now()
      const settled = await Promise.allSettled(Array.from({ length: workers }, async () => {
        const times = []
        for (let i = 0; i < requests / workers; i += 1) {
          const begin = performance.now()
          await exportBytes(collection.id, bearer, expected)
          times.push(performance.now() - begin)
        }
        return times
      }))
      const elapsed = performance.now() - start
      assert.ok(settled.every(row => row.status === 'fulfilled'), 'measured export failed')
      const samples = settled.flatMap(row => row.value).sort((a, b) => a - b)
      assert.equal(samples.length, requests)
      assert.ok(elapsed > 0)
      const after = await settleU02Metrics(scrape, before[U02_COUNT] + requests)
      assert.equal(after[U02_COUNT] - before[U02_COUNT], requests)
      const quantile = p => samples[Math.ceil(samples.length * p) - 1]
      const report = { kind: 'u02-machine-export-ci-summary', variables: size, workers, requests,
        passed: samples.length, bytesPerResponse: expected.length, elapsedMs: elapsed,
        requestsPerSecond: requests * 1000 / elapsed, latencyMs: { p50: quantile(0.5), p95: quantile(0.95), max: samples.at(-1) },
        metricSnapshots: { before, after }, scope: 'isolated-loopback-fixed-count' }
      const output = JSON.stringify(report)
      assert.ok(!output.includes(token.token) && !output.includes(cookie))
      console.log(output)
    }
    await fixtureApi('tokens/' + token.id + '/revoke', 'POST', { revision: 1 })
    await exportBytes(collection.id, bearer, null, 401)
    await fixtureApi('tokens/' + token.id, 'DELETE', { revision: 2 }, 204)
    await exportBytes(collection.id, session, expected)
    assert.deepEqual(await fixtureApi(variablePath), variables)
    await apply(collection.id, '')
    assert.deepEqual(await fixtureApi(variablePath), [])
    await exportBytes(collection.id, session, Buffer.alloc(0))
    await fixtureApi('collections/' + collection.id, 'DELETE', { variableCount: 0 }, 204)
  }
  assert.deepEqual(await fixtureApi('folders/' + folder.id + '/collections'), [])
  await fixtureApi('folders/' + folder.id, 'DELETE', { collectionCount: 0, variableCount: 0 }, 204)
}

async function verifyUsageSessionCohort(dir, target, fixtureApi, measuredSize = 0, foreign, u01Profile = null) {
  assert.ok([null, 'U01-B', 'U01-C'].includes(u01Profile))
  const workerCount = u01Profile === 'U01-B' ? 1 : 5
  const original = await fixtureApi('users')
  const configs = []
  const createdIds = new Set()
  const credentials = []
  const suffix = randomBytes(6).toString('hex')
  for (let worker = 1; worker <= workerCount; worker += 1) {
    const username = 'cohort-' + worker + '-' + suffix
    const password = 'Aa1$PERF_TEST_LITERAL#' + randomBytes(18).toString('hex')
    const user = await fixtureApi('users', 'POST', { username, password })
    assert.ok(Number.isSafeInteger(user.id) && user.id > 1 && !createdIds.has(user.id) &&
      !original.some(item => item.id === user.id) && user.username === username && user.enabled === true)
    createdIds.add(user.id)
    credentials.push(username, password)
    configs.push(parseSessionConfig(['--target', target, '--channel', 'chrome'], {
      ENVSHELF_PERF_USERNAME: username, ENVSHELF_PERF_PASSWORD: password,
    }))
  }
  if (measuredSize) {
    await verifyUsageMeasuredBrowserCohort(dir, configs, credentials, target, foreign, measuredSize, u01Profile)
    for (const id of createdIds) {
      await fixtureApi('users/' + id, 'DELETE')
    }
    assert.deepEqual(await fixtureApi('users'), original)
    return
  }
  const events = []
  const result = await probeUsageSessionCohort(configs, { emit: event => events.push(event) })
  assert.ok(credentials.every(secret => !JSON.stringify({ result, events }).includes(secret)))
  if (result.status !== 'PASS') {
    console.log(JSON.stringify({ result, events }))
  }
  assert.equal(result.status, 'PASS')
  assert.equal(result.workers.length, 5)
  assert.equal(result.workers.filter(worker => worker.peerVerified).length, 4)
  const starts = events.filter(event => event.event === 'START')
  assert.equal(starts.length, 5)
  assert.equal(new Set(starts.map(event => event.runId)).size, 5)
  const firstEnd = events.findIndex(event => event.worker === 1 && event.event === 'END')
  const firstLogout = events.findIndex(event => event.worker === 1 && event.action === 'logout')
  assert.ok(firstLogout >= 0 && firstEnd > firstLogout)
  for (let worker = 1; worker <= 5; worker += 1) {
    const own = events.filter(event => event.worker === worker)
    const actions = own.filter(event => event.event === 'ACTION')
    assert.deepEqual(actions.map(event => event.action), worker === 1 ?
      ['login', 'session_reload', 'logout', 'signed_out_reload'] :
      ['login', 'session_reload', 'session_reload', 'logout', 'signed_out_reload'])
    assert.ok(actions.every(event => event.status === 'PASS'))
    assert.equal(own.at(-1).event, 'END')
    assert.equal(own.at(-1).status, 'PASS')
    assert.ok(events.indexOf(actions[1]) < firstLogout)
    if (worker !== 1) {
      assert.ok(events.indexOf(actions[2]) > firstEnd)
    }
  }
  await verifyUsageOwnedFixtureCohort(dir, configs, credentials)
  for (const id of createdIds) {
    await fixtureApi('users/' + id, 'DELETE')
  }
  assert.deepEqual(await fixtureApi('users'), original)
  console.log(JSON.stringify({ kind: 'usage-session-cohort-ci-summary',
    workers: result.workers, independentRunIds: starts.length, finalized: 5 }))
}

async function verifyUsageOwnedFixtureCohort(dir, configs, credentials) {
  const journals = configs.map((_, index) => join(dir, 'usage-owned-cohort-' + (index + 1) + '.jsonl'))
  const events = []
  const result = await probeUsageOwnedCohort(configs, { journals, emit: event => events.push(event) })
  assert.ok(credentials.every(secret => !JSON.stringify({ result, events }).includes(secret)))
  if (result.status !== 'PASS') {
    console.log(JSON.stringify({ result, events: events.filter(event => event.event !== 'NETWORK').slice(-60) }))
  }
  assert.equal(result.status, 'PASS')
  assert.ok(result.workers.every(worker => worker.ready && worker.verified && worker.cleaned && worker.status === 'PASS'))
  assert.deepEqual(result.claimed, { projects: 10, environments: 20, variables: 200 })
  const starts = events.filter(event => event.event === 'START')
  assert.equal(starts.length, 5)
  assert.equal(new Set(starts.map(event => event.runId)).size, 5)
  const ids = { projects: new Set(), environments: new Set(), variables: new Set() }
  const lastVerified = events.findLastIndex(event => event.event === 'USAGE_COHORT_VERIFIED')
  const firstCleanup = events.findIndex(event => event.fixturePhase === 'cleanup')
  assert.ok(lastVerified >= 0 && firstCleanup > lastVerified)
  assert.equal(events.filter(event => event.event === 'USAGE_COHORT_VERIFIED').length, 5)
  for (let worker = 1; worker <= 5; worker += 1) {
    const own = events.filter(event => event.worker === worker)
    const runId = own[0].runId
    const records = (await readFile(journals[worker - 1], 'utf8')).trim().split('\n').map(JSON.parse)
    assert.ok(records.every(record => record.runId === runId))
    assert.equal(records.at(-1).event, 'COMPLETE')
    assert.ok(!records.some(record => record.event === 'RECOVERY_REQUIRED'))
    const ready = records.filter(record => record.event === 'USAGE_COHORT_READY')
    assert.equal(ready.length, 1)
    assert.equal(records.filter(record => record.event === 'USAGE_COHORT_VERIFIED').length, 1)
    const committed = records.filter(record => record.event === 'COMMITTED')
    const intents = records.filter(record => record.event === 'INTENT')
    assert.equal(intents.length, 132)
    assert.equal(committed.length, 132)
    assert.deepEqual(intents.map(({ method, path }) => [method, path]), committed.map(({ method, path }) => [method, path]))
    assert.equal(committed.filter(record => record.path.endsWith('/reveal')).length, 40)
    assert.ok(!records.some(record => record.event === 'REJECTED'))
    const creations = committed.filter(record => record.method === 'POST' && /(?:\/folders|\/collections|\/variables)$/.test(record.path))
    const deletions = committed.filter(record => record.method === 'DELETE' || record.path.endsWith('/bulk-delete'))
    assert.equal(creations.length, 46)
    assert.equal(deletions.length, 46)
    for (const [kind, count] of [['projects', 2], ['environments', 4], ['variables', 40]]) {
      assert.equal(ready[0][kind].length, count)
      const created = creations.filter(record => kind === 'projects' ? record.path === '/api/v1/folders' :
        kind === 'environments' ? record.path.endsWith('/collections') : record.path.endsWith('/variables'))
      const removed = deletions.filter(record => kind === 'projects' ? /^\/api\/v1\/folders\/\d+$/.test(record.path) :
        kind === 'environments' ? /^\/api\/v1\/collections\/\d+$/.test(record.path) : record.path.endsWith('/bulk-delete'))
      const expected = ready[0][kind].map(item => item.id).sort((a, b) => a - b)
      assert.deepEqual(created.map(record => record.object.id).sort((a, b) => a - b), expected)
      assert.deepEqual(removed.map(record => record.object.id).sort((a, b) => a - b), expected)
      for (const id of expected) {
        assert.ok(!ids[kind].has(id))
        ids[kind].add(id)
      }
    }
    assert.equal(own.filter(event => event.fixturePhase === 'cohort_verify' && event.action === 'usage_verify_rows').length, 4)
    assert.ok(own.filter(event => event.event === 'ACTION').every(event => event.status === 'PASS'))
    assert.deepEqual(own.filter(event => event.event === 'ACTION' && event.fixturePhase === undefined).map(event => event.action),
      ['login', 'session_reload', 'logout', 'signed_out_reload'])
    assert.equal(own.at(-1).status, 'PASS')
    if (worker > 1) {
      const precedingEnd = events.findIndex(event => event.worker === worker - 1 && event.event === 'END')
      assert.ok(precedingEnd >= 0 && events.indexOf(own.find(event => event.fixturePhase === 'cleanup')) > precedingEnd)
    }
    assert.ok(credentials.every(secret => !JSON.stringify(records).includes(secret)))
    assert.ok(!JSON.stringify(records).includes('synthetic-1-'))
  }
  assert.deepEqual(Object.fromEntries(Object.entries(ids).map(([kind, values]) => [kind, values.size])), result.claimed)
  assert.ok(credentials.every(secret => !JSON.stringify({ result, events }).includes(secret)))
  console.log(JSON.stringify({ kind: 'usage-owned-cohort-ci-summary', workers: result.workers,
    claimed: result.claimed, independentRunIds: starts.length, finalized: 5 }))
}

async function verifyUsageMeasuredBrowserCohort(dir, configs, credentials, target, { unrelated, existing, existingVariable }, size, u01Profile = null) {
  assert.ok([10, 100].includes(size))
  assert.ok([null, 'U01-B', 'U01-C'].includes(u01Profile))
  const u01 = u01Profile !== null
  const serial = u01Profile === 'U01-B'
  const workerCount = serial ? 1 : 5
  assert.equal(configs.length, workerCount)
  if (u01) {
    assert.equal(size, serial ? 100 : 10)
  }
  const initialPerWorker = size * 4
  const blocks = u01 ? 3 : 1
  const perWorker = blocks * 100
  const count = perWorker * workerCount
  const paceMs = serial ? 1500 : u01 ? 2050 : 250
  const image = process.env.ENVSHELF_PERF_FIXTURE_IMAGE
  if (image) {
    assert.equal(image, '193002818/envshelf:v-trial-20261220-02')
  }
  const fixtureProfile = image ? USAGE_FIXTURE_PROFILES.published : USAGE_FIXTURE_PROFILES.native
  const deletionOperations = maintenanceOperations(fixtureProfile)
  const perImportMaintenance = [...deletionOperations, ...deletionOperations].sort()
  // Disposable integration evidence only. Non-origin fingerprints are
  // synthetic placeholders, not authorization or verified target identity.
  const u01Input = u01 ? { version: 1, profile: u01Profile, blocksPerWorker: blocks, seed: 42, paceMs,
    warmupMs: 1000, cooldownMs: 1000, targetMeasureMs: 600000, measureLimitMs: 900000,
    target: { scope: 'isolated-disposable', originSha256: createHash('sha256').update(target).digest('hex'),
      imageDigest: 'sha256:' + 'a'.repeat(64), revision: 'b'.repeat(40), volumeSha256: 'c'.repeat(64) },
    monitor: { originSha256: 'd'.repeat(64), labelsSha256: 'e'.repeat(64) } } : null
  const journals = configs.map((_, index) => join(dir, 'usage-measured-cohort-' + (index + 1) + '.jsonl'))
  const events = []
  const measuredProbe = size === 100 ? probeLargeUsageMeasuredCohort : probeUsageMeasuredCohort
  const result = u01 ? await probeU01FixtureCohort(configs, u01Input, { journals, emit: event => events.push(event) }) :
    await measuredProbe(configs, { journals, emit: event => events.push(event) })
  assert.ok(credentials.every(secret => !JSON.stringify({ result, events }).includes(secret)))
  if (result.status !== 'PASS') {
    const diagnostic = u01 ? { kind: 'u01-integration-failure', reason: result.reason, measurement: result.measurement,
      blocks: result.blocks } : buildUsageCohortFailureDiagnostic(result, events, size)
    assert.ok(credentials.every(secret => !JSON.stringify(diagnostic).includes(secret)))
    console.log(JSON.stringify(diagnostic))
    console.log(JSON.stringify({ workers: result.workers, claimed: result.claimed, reason: result.schedule?.reason,
      events: events.filter(event => event.event !== 'NETWORK').map(({ records, ...event }) => event).slice(-40) }))
  }
  assert.equal(result.status, 'PASS')
  assert.deepEqual(result.claimed, { projects: 2 * workerCount, environments: 4 * workerCount,
    variables: (initialPerWorker + blocks * 20) * workerCount })
  assert.equal(result.workers.length, workerCount)
  assert.ok(result.workers.every(worker => worker.ready && worker.verified && worker.cleaned && worker.status === 'PASS'))
  const report = result.schedule
  assert.equal(report.measureLimitMs, u01 ? 900000 : 360000)
  assert.deepEqual([report.status, report.reason, report.recoveryRequired, report.plannedActions, report.peakInFlight],
    ['PASS', 'PLAN_COMPLETE', false, count, workerCount])
  assert.deepEqual([report.summary.total, report.summary.passed, report.summary.failed], [count, count, 0])
  for (const [family, weight] of Object.entries(USAGE_WEIGHTS)) {
    assert.deepEqual([report.families[family].total, report.families[family].passed, report.families[family].failed],
      [weight * workerCount * blocks, weight * workerCount * blocks, 0])
  }
  assert.deepEqual(report.phases.map(phase => phase.name), ['prepare', 'warmup', 'measure', 'cooldown', 'cleanup'])
  const measure = report.phases[2]
  const plan = compileUsagePlan({ version: 1, workers: workerCount, variablesPerEnvironment: size, blocksPerWorker: blocks,
    seed: 42, paceMs, warmupMs: 1000, cooldownMs: 1000 })
  const starts = events.filter(event => event.event === 'START')
  assert.equal(starts.length, workerCount)
  assert.equal(new Set(starts.map(event => event.runId)).size, workerCount)
  assert.ok(starts.every(event => event.scenario === (u01 ? 'usage_u01_fixture_cohort' : size === 100 ? 'usage_large_measured_cohort' : 'usage_measured_cohort')))
  assert.equal(events.filter(event => event.event === 'USAGE_COHORT_VERIFIED').length, workerCount)
  assert.ok(events.findLastIndex(event => event.event === 'USAGE_COHORT_VERIFIED') <
    events.findIndex(event => event.fixturePhase === 'measure'))
  const seen = { projects: new Set([unrelated.id]), environments: new Set([existing.id]), variables: new Set([existingVariable.id]) }
  const traffic = []
  const identity = ({ worker, index, block, family, variant }) => ({ worker, index, block, family, variant })
  for (const { worker, actions } of plan.workers) {
    const expected = actions.map(task => ({ worker, ...task }))
    const own = events.filter(event => event.worker === worker)
    const runId = own[0].runId
    const tasks = report.actions.filter(task => task.worker === worker)
    assert.deepEqual(tasks.map(identity), expected)
    assert.ok(tasks.every(task => task.status === 'PASS' && measure.startedAt <= task.startedAt && task.endedAt <= measure.endedAt))
    assert.ok(tasks.every((task, i) => i === 0 || tasks[i - 1].endedAt <= task.startedAt))
    const records = (await readFile(journals[worker - 1], 'utf8')).trim().split('\n').map(JSON.parse)
    assert.ok(records.every(row => row.runId === runId))
    assert.equal(records.at(-1).event, 'COMPLETE')
    if (u01) {
      assert.equal(records[0].event, 'BEGIN')
      assert.equal(records[0].targetHash, u01Input.target.originSha256)
      assert.equal(records.at(-1).remaining, 0)
    }
    assert.ok(!records.some(row => ['RECOVERY_REQUIRED', 'REJECTED'].includes(row.event)))
    assert.ok(credentials.every(secret => !JSON.stringify(records).includes(secret)))
    const ready = records.filter(row => row.event === 'USAGE_COHORT_READY')
    assert.equal(ready.length, 1)
    const taskStarts = records.map((row, i) => row.event === 'USAGE_TASK_BEGIN' ? i : -1).filter(i => i >= 0)
    const taskEnds = records.map((row, i) => row.event === 'USAGE_TASK_VERIFIED' ? i : -1).filter(i => i >= 0)
    assert.deepEqual([taskStarts.length, taskEnds.length], [perWorker, perWorker])
    assert.ok(records.findIndex(row => row.event === 'USAGE_COHORT_VERIFIED') < taskStarts[0])
    const commits = records.filter(row => row.event === 'COMMITTED')
    assert.deepEqual(records.filter(row => row.event === 'INTENT').map(row => [row.method, row.path]),
      commits.map(row => [row.method, row.path]))
    const baseline = records.slice(0, taskStarts[0]).filter(row => row.event === 'COMMITTED')
    const cleanup = records.slice(taskEnds.at(-1) + 1).filter(row => row.event === 'COMMITTED')
    assert.equal(cleanup.length, initialPerWorker + 6)
    assert.equal(baseline.filter(row => row.path.endsWith('/reveal')).length, initialPerWorker)
    const ids = rows => rows.map(row => row.object.id).sort((a, b) => a - b)
    for (const [kind, count, created, removed] of [
      ['projects', 2, baseline.filter(row => row.path === '/api/v1/folders'), cleanup.filter(row => row.method === 'DELETE' && row.path.startsWith('/api/v1/folders/'))],
      ['environments', 4, baseline.filter(row => row.path.endsWith('/collections')), cleanup.filter(row => row.method === 'DELETE' && row.path.startsWith('/api/v1/collections/'))],
      ['variables', initialPerWorker, baseline.filter(row => row.path.endsWith('/variables')), cleanup.filter(row => row.path.endsWith('/bulk-delete'))],
    ]) {
      assert.equal(created.length, count)
      assert.deepEqual(ids(created), ids(removed))
      assert.deepEqual(ids(created), ready[0][kind].map(row => row.id).sort((a, b) => a - b))
      for (const id of ids(created)) {
        assert.ok(!seen[kind].has(id))
        seen[kind].add(id)
      }
    }
    const networks = own.filter(event => event.event === 'USAGE_NETWORK')
    assert.equal(networks.length, 1)
    const network = networks[0]
    assert.deepEqual([network.status, network.limit, network.dropped, network.unfinished, network.overlap, network.preWindowDropped,
      network.scopeActiveAtClose, network.summary.failed], ['COMPLETE', USAGE_NETWORK_LIMIT, 0, 0, 0, 0, false, 0])
    assert.ok(measure.startedAt <= network.windowStartedAt && network.windowEndedAt <= measure.endedAt)
    assert.ok(network.windowStartedAt <= tasks[0].startedAt && tasks.at(-1).endedAt <= network.windowEndedAt)
    assert.equal(network.summary.total, network.records.length)
    assert.equal(network.observedStarts, network.records.length)
    assert.ok(network.records.every(row => row.worker === worker && row.outcome === '2xx' && row.group !== 'auth' &&
      tasks[row.logicalIndex - 1]?.startedAt <= row.startedAt && row.startedAt <= row.endedAt &&
      row.endedAt <= tasks[row.logicalIndex - 1]?.endedAt))
    const classes = Object.fromEntries(Object.entries(network.byTrafficClass).map(([kind, stats]) => [kind, stats.total]))
    assert.equal(classes.unattributed, 0)
    assert.equal(Object.values(classes).reduce((sum, count) => sum + count, 0), network.observedStarts)
    assert.deepEqual([classes.verification, classes.fixture_maintenance], [blocks * (10 + 5 * (size + 2)), 5 * perImportMaintenance.length * blocks])
    assert.equal(network.byOperation['GET export'].total, 10 * blocks)
    assert.equal(network.byOperation['POST compare'].total, 10 * blocks)
    for (const [i, task] of expected.entries()) {
      const route = usageTaskRoute(task, { worker, clipboard: plan.clipboard })
      assert.deepEqual(identity(records[taskStarts[i]]), task)
      assert.deepEqual(identity(records[taskEnds[i]]), task)
      assert.equal(records[taskEnds[i]].route, route)
      assert.ok(taskStarts[i] < taskEnds[i] && (i === perWorker - 1 || taskEnds[i] < taskStarts[i + 1]))
      const segment = records.slice(taskStarts[i] + 1, taskEnds[i])
      const committed = segment.filter(row => row.event === 'COMMITTED')
      assert.deepEqual(segment.filter(row => row.event === 'INTENT').map(row => [row.method, row.path]), committed.map(row => [row.method, row.path]))
      assert.equal(committed.length, { browse: 0, search: 0, revealHide: 1, copyKey: 0, copyValue: 1, download: 0,
        copyAll: 0, compare: 1, write: 6, importAdditive: size + 7 }[route])
      const taskRequests = network.records.filter(row => row.logicalIndex === task.index)
      const observed = taskRequests.filter(row => row.method !== 'GET')
      if (serial) {
        assert.equal(taskRequests.filter(row => row.method === 'GET' && row.group === 'export').length,
          ['download', 'copyAll'].includes(route) ? 1 : 0)
        if (route === 'copyKey') {
          assert.equal(taskRequests.length, 0)
        }
      }
      assert.deepEqual(observed.map(row => row.method + ' ' + row.group).sort(), committed.map(row => {
        const { method, group } = classifyRequest(target + row.path, row.method, target)
        return method + ' ' + group
      }).sort())
      assert.equal(observed.filter(row => row.trafficClass === 'verification').length, route === 'write' ? 1 : route === 'importAdditive' ? size + 2 : 0)
      assert.equal(observed.filter(row => row.trafficClass === 'fixture_maintenance').length, route === 'importAdditive' ? 2 : 0)
      assert.deepEqual(taskRequests.filter(row => row.trafficClass === 'fixture_maintenance')
        .map(row => row.method + ' ' + row.group).sort(), route === 'importAdditive' ? perImportMaintenance : [])
      if (route === 'write' || route === 'importAdditive') {
        const created = route === 'write' ? committed.filter(row => row.path.endsWith('/variables')).map(row => row.object.id) :
          segment.filter(row => row.event === 'IMPORTED_VARIABLES').flatMap(row => row.objects.map(item => item.id))
        assert.equal(created.length, route === 'write' ? 1 : 2)
        assert.deepEqual(committed.filter(row => row.path.endsWith('/bulk-delete')).map(row => row.object.id), created)
        for (const id of created) {
          assert.ok(!seen.variables.has(id))
          seen.variables.add(id)
        }
      }
    }
    assert.ok(own.filter(row => row.event === 'ACTION').every(row => row.status === 'PASS'))
    if (serial) {
      for (const [name, count] of [['usage_copy_key', 7], ['usage_copy_value', 6], ['usage_copy_dotenv', 5], ['usage_download_dotenv', 5]]) {
        assert.equal(own.filter(row => row.event === 'ACTION' && row.fixturePhase === 'measure' && row.action === name).length, count * blocks)
      }
    }
    assert.deepEqual(own.filter(row => row.event === 'ACTION' && row.fixturePhase === undefined).map(row => row.action),
      ['login', 'session_reload', 'logout', 'signed_out_reload'])
    assert.equal(own.at(-1).status, 'PASS')
    if (worker > 1) {
      assert.ok(events.findIndex(row => row.worker === worker - 1 && row.event === 'END') <
        events.indexOf(own.find(row => row.fixturePhase === 'cleanup')))
    }
    traffic.push({ worker, ...classes, httpRequests: network.observedStarts })
  }
  assert.deepEqual(Object.fromEntries(Object.entries(seen).map(([kind, ids]) => [kind, ids.size - 1])), result.claimed)
  const unified = u01 ? buildU01BrowserCohortReport(u01Input, result, events, fixtureProfile) : buildUsageCohortReport(result, events, size, fixtureProfile)
  assert.equal(unified.status, 'PASS')
  assert.deepEqual(unified.logicalActions, report.summary)
  assert.deepEqual(unified.families, report.families)
  assert.equal(unified.window.httpRequests, traffic.reduce((sum, item) => sum + item.httpRequests, 0))
  assert.deepEqual(unified.workers.map(worker => ({ worker: worker.worker,
    ...Object.fromEntries(Object.entries(worker.http.byTrafficClass).map(([kind, stats]) => [kind, stats.total])),
    httpRequests: worker.http.summary.total })), traffic)
  if (u01) {
    assert.equal(unified.targetAuthorization, 'NOT_GRANTED')
    assert.equal(unified.performanceAcceptance, 'NOT_ESTABLISHED')
    assert.equal(unified.blocks.length, workerCount * blocks)
    assert.ok(credentials.every(secret => !JSON.stringify(unified).includes(secret)))
    const { workers, ...aggregate } = unified
    console.log(JSON.stringify({ kind: 'u01-fixture-cohort-ci-summary', profile: u01Profile, aggregate, finalized: workers.length }))
    return
  }
  const monitoring = await collectUsageCohortPrometheus(undefined, result, events, size,
    { fixtureProfile, fetcher: () => assert.fail('unconfigured monitor') })
  assert.deepEqual([monitoring.status, monitoring.reason], ['UNAVAILABLE', 'NOT_CONFIGURED'])
  assert.deepEqual(monitoring.window, unified.window)
  assert.ok(credentials.every(secret => !JSON.stringify({ unified, monitoring }).includes(secret)))
  const { workers: integratedWorkers, ...aggregate } = unified
  console.log(JSON.stringify({ kind: 'usage-cohort-integrated-summary', aggregate, monitoring }))
  for (const worker of integratedWorkers) {
    console.log(JSON.stringify({ kind: 'usage-cohort-integrated-worker', variablesPerEnvironment: size, ...worker }))
  }
  console.log(JSON.stringify({ kind: 'usage-measured-cohort-ci-summary', variablesPerEnvironment: size, workers: result.workers, claimed: result.claimed,
    logicalActions: report.summary, families: report.families, phases: report.phases, peakInFlight: report.peakInFlight,
    independentRunIds: starts.length, finalized: 5, traffic }))
}

async function verifyUsageSchedule(dir, sessionConfig, env, target, size, { unrelated, existing, existingVariable }) {
  const scheduleJournal = join(dir, 'usage-schedule-' + size + '.jsonl')
  const scheduleEvents = []
  const scheduledProbe = size === 100 ? probeLargeUsageSchedule : probeUsageSchedule
  const scheduled = await scheduledProbe(sessionConfig, { workspaceJournal: scheduleJournal,
    emit: event => scheduleEvents.push(event) })
  if (scheduled.status !== 'PASS') {
    console.log(JSON.stringify(scheduleEvents.filter(event => event.event !== 'NETWORK').map(event => {
      if (event.event !== 'USAGE_NETWORK') {
        return event
      }
      const { records, ...summary } = event
      return summary
    })))
  }
  assert.deepEqual([scheduled.status, scheduled.code], ['PASS', 'OK'])
  assert.equal(scheduleEvents[0].scenario, size === 100 ? 'usage_large_schedule' : 'usage_schedule')
  const reports = scheduleEvents.filter(event => event.event === 'USAGE_SCHEDULE')
  assert.equal(reports.length, 1)
  const report = reports[0]
  assert.equal(report.runId, scheduled.runId)
  assert.equal(report.measureLimitMs, 360000)
  assert.deepEqual(scheduleEvents.at(-1), scheduled)
  assert.deepEqual([report.status, report.reason, report.recoveryRequired, report.plannedActions, report.peakInFlight],
    ['PASS', 'PLAN_COMPLETE', false, 100, 1])
  assert.deepEqual(report.preparation, [{ worker: 1, status: 'PASS' }])
  assert.deepEqual(report.cleaning, [{ worker: 1, status: 'PASS' }])
  const expected = compileUsagePlan({ version: 1, workers: 1, variablesPerEnvironment: size, blocksPerWorker: 1,
    seed: 42, paceMs: 250, warmupMs: 1000, cooldownMs: 1000 })
  const tasks = expected.workers[0].actions.map(task => ({ worker: 1, ...task }))
  assert.deepEqual(report.actions.map(({ worker, index, block, family, variant }) => ({ worker, index, block, family, variant })), tasks)
  assert.ok(report.actions.every(action => action.status === 'PASS' && action.elapsedMs >= 0))
  assert.deepEqual([report.summary.total, report.summary.passed, report.summary.failed], [100, 100, 0])
  for (const [family, count] of Object.entries(USAGE_WEIGHTS)) {
    assert.deepEqual([report.families[family].total, report.families[family].passed, report.families[family].failed], [count, count, 0])
  }
  assert.deepEqual(report.phases.map(phase => phase.name), ['prepare', 'warmup', 'measure', 'cooldown', 'cleanup'])
  const [prep, warm, measure, cool, clean] = report.phases
  assert.ok(warm.elapsedMs >= 999 && cool.elapsedMs >= 999)
  for (const [index, phase] of report.phases.entries()) {
    assert.ok(phase.startedAt <= phase.endedAt && phase.elapsedMs >= 0)
    if (index > 0) {
      assert.ok(report.phases[index - 1].endedAt <= phase.startedAt)
    }
  }
  for (const [index, task] of report.actions.entries()) {
    assert.ok(measure.startedAt <= task.startedAt && task.startedAt <= task.endedAt && task.endedAt <= measure.endedAt)
    if (index > 0) {
      assert.ok(report.actions[index - 1].endedAt <= task.startedAt)
    }
  }
  const subactions = scheduleEvents.filter(event => event.event === 'ACTION')
  assert.ok(subactions.every(event => event.status === 'PASS'))
  assert.deepEqual(subactions.filter(event => event.fixturePhase === undefined).map(event => event.action),
    ['login', 'session_reload', 'logout', 'signed_out_reload'])
  assert.ok(subactions.filter(event => ['login', 'session_reload'].includes(event.action)).every(event => event.endedAt <= prep.startedAt))
  assert.ok(subactions.filter(event => ['logout', 'signed_out_reload'].includes(event.action)).every(event => event.startedAt >= clean.endedAt))
  const measured = subactions.filter(event => event.fixturePhase === 'measure')
  assert.deepEqual([...new Set(measured.map(event => event.logicalIndex))], tasks.map(task => task.index))
  for (const event of measured) {
    const task = report.actions[event.logicalIndex - 1]
    assert.equal(event.family, task.family)
    assert.equal(event.variant, task.variant)
    assert.ok(task.startedAt <= event.startedAt && event.endedAt <= task.endedAt)
  }
  const records = (await readFile(scheduleJournal, 'utf8')).trim().split('\n').map(JSON.parse)
  assert.ok(records.every(record => record.runId === scheduled.runId))
  const taskStarts = records.map((record, index) => record.event === 'USAGE_TASK_BEGIN' ? index : -1).filter(index => index >= 0)
  const taskEnds = records.map((record, index) => record.event === 'USAGE_TASK_VERIFIED' ? index : -1).filter(index => index >= 0)
  assert.equal(taskStarts.length, 100)
  assert.equal(taskEnds.length, 100)
  const readyIndex = records.findIndex(record => record.event === 'USAGE_FIXTURE_READY')
  const original = records.slice(0, readyIndex).filter(record => record.event === 'COMMITTED')
  const originalVars = original.filter(record => /^\/api\/v1\/collections\/\d+\/variables$/.test(record.path))
  assert.equal(original.length, size * 4 + 6)
  assert.equal(originalVars.length, size * 4)
  const projects = original.filter(row => row.path === '/api/v1/folders')
  const environments = original.filter(row => /^\/api\/v1\/folders\/\d+\/collections$/.test(row.path))
  const ids = rows => rows.map(row => row.object.id).sort((a, b) => a - b)
  assert.deepEqual([projects.length, environments.length], [2, 4])
  assert.deepEqual([records[readyIndex].projects, records[readyIndex].environments, records[readyIndex].variables], [2, 4, size * 4])
  for (const [rows, foreign] of [[projects, unrelated], [environments, existing], [originalVars, existingVariable]]) {
    assert.equal(new Set(ids(rows)).size, rows.length)
    assert.ok(!ids(rows).includes(foreign.id))
  }
  const layout = usageFixture(size)
  for (const [i, project] of projects.entries()) {
    const children = environments.filter(row => row.object.folderId === project.object.id)
    assert.equal(children.length, 2)
    for (const [j, child] of children.entries()) {
      assert.deepEqual(originalVars.filter(row => row.object.collectionId === child.object.id).map(row => row.object.key),
        layout[i].environments[j].variables.map(item => item.key))
    }
  }
  const revisitIndex = records.findIndex(row => row.event === 'USAGE_FIXTURE_REVISITED')
  assert.ok(readyIndex < revisitIndex && revisitIndex < taskStarts[0])
  assert.equal(records[revisitIndex].variables, size * 4)
  const revisited = records.slice(readyIndex, revisitIndex).filter(row => row.event === 'COMMITTED')
  assert.ok(revisited.every(row => row.path === '/api/v1/variables/' + row.object.id + '/reveal'))
  assert.deepEqual(ids(revisited), ids(originalVars))
  assert.equal(subactions.filter(row => row.fixturePhase === 'prepare' && row.action === 'usage_create_variable').length, size * 4)
  assert.equal(subactions.filter(row => row.fixturePhase === 'revisit' && row.action === 'usage_verify_value').length, size * 4)
  assert.equal(subactions.filter(row => row.fixturePhase === 'cleanup' && row.action === 'usage_delete_variable').length, size * 4)
  for (const [i, task] of tasks.entries()) {
    const route = usageTaskRoute(task, { worker: 1, clipboard: 'serial' })
    assert.ok(taskStarts[i] < taskEnds[i] && (i === 99 || taskEnds[i] < taskStarts[i + 1]))
    const { worker, index, block, family, variant } = records[taskStarts[i]]
    assert.deepEqual({ worker, index, block, family, variant }, task)
    assert.equal(records[taskEnds[i]].route, route)
    const segment = records.slice(taskStarts[i] + 1, taskEnds[i])
    const intents = segment.filter(record => record.event === 'INTENT')
    const commits = segment.filter(record => record.event === 'COMMITTED')
    assert.deepEqual(intents.map(record => [record.method, record.path]), commits.map(record => [record.method, record.path]))
    assert.equal(commits.length, { browse: 0, search: 0, revealHide: 1, copyKey: 0, copyValue: 1,
      download: 0, copyAll: 0, compare: 1, write: 6, importAdditive: size + 7 }[route])
    if (route === 'write' || route === 'importAdditive') {
      const createdIds = route === 'write'
        ? commits.filter(record => /^\/api\/v1\/collections\/\d+\/variables$/.test(record.path)).map(record => record.object.id)
        : segment.filter(record => record.event === 'IMPORTED_VARIABLES').flatMap(record => record.objects.map(item => item.id))
      assert.equal(createdIds.length, route === 'write' ? 1 : 2)
      assert.ok(createdIds.every(id => !originalVars.some(record => record.object.id === id)))
      assert.deepEqual(commits.filter(record => record.path.endsWith('/bulk-delete')).map(record => record.object.id), createdIds)
    }
  }
  const networkEvents = scheduleEvents.filter(event => event.event === 'USAGE_NETWORK')
  assert.equal(networkEvents.length, 1)
  const network = networkEvents[0]
  assert.equal(network.runId, scheduled.runId)
  assert.deepEqual([network.status, network.limit, network.dropped, network.unfinished, network.overlap, network.preWindowDropped],
    ['COMPLETE', USAGE_NETWORK_LIMIT, 0, 0, 0, 0])
  assert.ok(measure.startedAt <= network.windowStartedAt && network.windowEndedAt <= measure.endedAt)
  assert.ok(network.records.every(row => network.windowStartedAt <= row.startedAt &&
    row.startedAt <= row.endedAt && row.endedAt <= network.windowEndedAt && row.outcome === '2xx' && row.group !== 'auth'))
  assert.equal(network.observedStarts, network.records.length)
  assert.equal(network.summary.total, network.records.length)
  assert.equal(network.summary.failed, 0)
  assert.equal(network.byOperation['GET export'].total, 10)
  assert.equal(network.byOperation['POST compare'].total, 10)
  // Keep total HTTP evidence intact while exposing the extra correctness
  // and fixture-maintenance traffic generated by the test itself.
  assert.equal(network.scopeActiveAtClose, false)
  const traffic = network.byTrafficClass
  assert.deepEqual(Object.keys(traffic), ['business_task', 'verification', 'fixture_maintenance', 'unattributed'])
  assert.equal(Object.values(traffic).reduce((sum, stats) => sum + stats.total, 0), network.observedStarts)
  assert.equal(traffic.business_task.byOperation['GET export'].total, 10)
  assert.equal(traffic.business_task.byOperation['POST compare'].total, 10)
  assert.equal(traffic.verification.byOperation['POST variables'].total, 10 + 5 * (size + 2))
  assert.equal(traffic.fixture_maintenance.byOperation['POST variables'].total, 10)
  assert.ok(network.records.filter(row => row.trafficClass === 'unattributed').every(row => row.method === 'GET'))
  for (const row of network.records.filter(row => row.trafficClass !== 'unattributed')) {
    assert.equal(row.worker, 1)
    const task = report.actions[row.logicalIndex - 1]
    assert.ok(task && task.startedAt <= row.startedAt && row.startedAt <= task.endedAt)
    if (row.trafficClass === 'verification') {
      assert.ok(['variable_write', 'import'].includes(task.family))
    } else if (row.trafficClass === 'fixture_maintenance') {
      assert.equal(task.family, 'import')
    }
  }
  for (const [i, task] of tasks.entries()) {
    const observed = network.records.filter(row => row.logicalIndex === task.index && row.method !== 'GET')
    const journal = records.slice(taskStarts[i] + 1, taskEnds[i]).filter(row => row.event === 'COMMITTED')
    assert.deepEqual(observed.map(row => row.method + ' ' + row.group).sort(), journal.map(row => {
      const { method, group } = classifyRequest(target + row.path, row.method, target)
      return method + ' ' + group
    }).sort())
    const route = usageTaskRoute(task, { worker: 1, clipboard: 'serial' })
    assert.equal(observed.filter(row => row.trafficClass === 'verification').length,
      route === 'write' ? 1 : route === 'importAdditive' ? size + 2 : 0)
    assert.equal(observed.filter(row => row.trafficClass === 'fixture_maintenance').length,
      route === 'importAdditive' ? 2 : 0)
  }

  // Match every measured mutation independently to the observed HTTP
  // method/group. Exclude setup, revisit, cleanup and session operations.
  const measuredCommits = records.slice(taskStarts[0], taskEnds.at(-1)).filter(record => record.event === 'COMMITTED')
  const expectedMutations = {}
  for (const record of measuredCommits) {
    const { method, group } = classifyRequest(target + record.path, record.method, target)
    const key = method + ' ' + group
    expectedMutations[key] = (expectedMutations[key] ?? 0) + 1
  }
  const actualMutations = Object.fromEntries(Object.entries(network.byOperation)
    .filter(([key]) => !key.startsWith('GET ')).map(([key, stats]) => [key, stats.total]))
  assert.deepEqual(actualMutations, expectedMutations)

  // Bind the monitor adapter to this actual browser run. The monitor
  // responses are synthetic; no deployed Prometheus or server timings
  // are inferred from this fixture.
  const monitor = prometheusConfig({
    ENVSHELF_PERF_PROMETHEUS_URL: 'https://monitor.example.test',
    ENVSHELF_PERF_PROMETHEUS_INSTANCE: 'synthetic-fixture',
    ENVSHELF_PERF_PROMETHEUS_STEP_SECONDS: '15',
    ENVSHELF_PERF_PROMETHEUS_MAX_AGE_SECONDS: '15',
  })
  const monitorStart = Math.ceil(Date.parse(network.windowStartedAt) / 1000)
  const monitorEnd = Math.ceil(Date.parse(network.windowEndedAt) / 1000) - 1
  let monitorQueries = 0
  const monitored = await collectUsagePrometheus(monitor, { schedule: report, network, end: scheduled },
    { fetcher: async url => {
      monitorQueries += 1
      const query = url.searchParams.get('query')
      const from = Number(url.searchParams.get('start'))
      const until = Number(url.searchParams.get('end'))
      assert.equal(from, monitorStart + (query.includes('rate(') ? 120 : 0))
      assert.equal(until, monitorEnd)
      assert.ok(query.includes('>= ' + monitorStart))
      const values = []
      for (let t = from; t <= until; t += 15) {
        values.push([t, query.startsWith('(up{') ? '1' : String(t - monitorStart + 100)])
      }
      return new Response(JSON.stringify({ status: 'success',
        data: { resultType: 'matrix', result: [{ metric: { job: 'envshelf', instance: 'synthetic-fixture' }, values }] } }))
    } })
  assert.equal(monitored.window.runId, scheduled.runId)
  assert.equal(monitored.window.startedAt, network.windowStartedAt)
  assert.equal(monitored.window.endedAt, network.windowEndedAt)
  assert.equal(monitored.window.httpRequests, network.observedStarts)
  assert.equal(monitored.window.logicalActions, 100)
  assert.equal(monitored.metrics.rss.code, 'OK')
  assert.ok(monitored.metrics.rss.summary.samples >= 1)
  assert.equal(monitorQueries, monitorStart + 120 <= monitorEnd ? 15 : 11)
  assert.equal(monitored.status, monitorStart + 120 <= monitorEnd ? 'COMPLETE' : 'PARTIAL')
  assert.ok(!JSON.stringify(monitored).includes('synthetic-fixture'))
  const cleanup = records.slice(taskEnds.at(-1) + 1).filter(record => record.event === 'COMMITTED')
  assert.equal(cleanup.length, size * 4 + 6)
  for (const [created, deleted] of [
    [originalVars, cleanup.filter(record => record.path.endsWith('/bulk-delete'))],
    [original.filter(record => /^\/api\/v1\/folders\/\d+\/collections$/.test(record.path)), cleanup.filter(record => record.method === 'DELETE' && record.path.startsWith('/api/v1/collections/'))],
    [original.filter(record => record.path === '/api/v1/folders'), cleanup.filter(record => record.method === 'DELETE' && record.path.startsWith('/api/v1/folders/'))],
  ]) {
    assert.deepEqual(created.map(record => record.object.id).sort((a, b) => a - b), deleted.map(record => record.object.id).sort((a, b) => a - b))
  }
  assert.deepEqual([records.at(-1).event, records.at(-1).remaining], ['COMPLETE', 0])
  assert.deepEqual([records.at(-2).event, records.at(-2).status, records.at(-2).completedActions], ['USAGE_SCHEDULE_RESULT', 'PASS', 100])
  for (const secret of ['synthetic-1-', 'synthetic-2-', 'synthetic-write-', 'synthetic-中文', env.ENVSHELF_PASSWORD]) {
    assert.ok(!JSON.stringify({ records, scheduleEvents }).includes(secret))
  }
  // Redacted hosted correctness fixture evidence; not deployed performance.
  console.log(JSON.stringify({ kind: 'usage-fixture-ci-summary', variablesPerEnvironment: size,
    plannedActions: report.plannedActions, phases: report.phases.map(({ name, elapsedMs }) => ({ name, elapsedMs })),
    logicalActions: report.summary, families: report.families, httpRequests: network.observedStarts,
    byTrafficClass: Object.fromEntries(Object.entries(traffic).map(([kind, stats]) => [kind, stats.total])) }))
}

async function verifyLargeUsageFixture(dir, config, { unrelated, existing, existingVariable }, env) {
  const journalPath = join(dir, 'usage-large.jsonl')
  const events = []
  const result = await probeLargeUsageFixture(config, { workspaceJournal: journalPath, emit: event => events.push(event) })
  if (result.status !== 'PASS') {
    // Bounded, redacted diagnostics; retain the last actions and final code.
    console.log(JSON.stringify(events.filter(event => event.event !== 'NETWORK').slice(-24)))
  }
  assert.deepEqual([result.status, result.code], ['PASS', 'OK'])
  assert.equal(events[0].scenario, 'usage_large_fixture')
  assert.deepEqual(events.at(-1), result)
  assert.ok(!events.some(event => ['USAGE_SCHEDULE', 'USAGE_NETWORK'].includes(event.event)))
  const records = (await readFile(journalPath, 'utf8')).trim().split('\n').map(JSON.parse)
  assert.ok(records.every(record => record.runId === result.runId))
  const begin = records.findIndex(record => record.event === 'USAGE_FIXTURE_BEGIN')
  const ready = records.findIndex(record => record.event === 'USAGE_FIXTURE_READY')
  const revisit = records.findIndex(record => record.event === 'USAGE_FIXTURE_REVISITED')
  const router = records.findIndex(record => record.event === 'USAGE_ROUTER_SAMPLE_VERIFIED')
  assert.ok(begin > 0 && begin < ready && ready < revisit && revisit < router)
  assert.deepEqual([records[begin].variablesPerEnvironment, records[ready].projects, records[ready].environments,
    records[ready].variables, records[revisit].variables, records[router].tasks], [100, 2, 4, 400, 400, 12])
  const intents = records.filter(record => record.event === 'INTENT')
  const commits = records.filter(record => record.event === 'COMMITTED')
  assert.deepEqual(intents.map(record => [record.method, record.path]), commits.map(record => [record.method, record.path]))
  assert.ok(!records.some(record => ['REJECTED', 'RECOVERY_REQUIRED'].includes(record.event)))
  const created = records.slice(begin, ready).filter(record => record.event === 'COMMITTED')
  const projects = created.filter(record => record.path === '/api/v1/folders')
  const environments = created.filter(record => /^\/api\/v1\/folders\/\d+\/collections$/.test(record.path))
  const variables = created.filter(record => /^\/api\/v1\/collections\/\d+\/variables$/.test(record.path))
  const ids = rows => rows.map(record => record.object.id).sort((a, b) => a - b)
  assert.deepEqual([created.length, projects.length, environments.length, variables.length], [406, 2, 4, 400])
  for (const [rows, foreign] of [[projects, unrelated], [environments, existing], [variables, existingVariable]]) {
    assert.equal(new Set(ids(rows)).size, rows.length)
    assert.ok(!ids(rows).includes(foreign.id))
  }
  const layout = usageFixture(100)
  for (const [i, project] of projects.entries()) {
    const children = environments.filter(record => record.object.folderId === project.object.id)
    assert.equal(children.length, 2)
    for (const [j, child] of children.entries()) {
      const entries = variables.filter(record => record.object.collectionId === child.object.id)
      assert.deepEqual(entries.map(record => record.object.key), layout[i].environments[j].variables.map(item => item.key))
    }
  }
  const revisited = records.slice(ready, revisit).filter(record => record.event === 'COMMITTED')
  assert.ok(revisited.every(record => record.path === '/api/v1/variables/' + record.object.id + '/reveal'))
  assert.deepEqual(ids(revisited), ids(variables))
  const sample = records.slice(revisit, router)
  const tasks = sample.filter(record => record.event === 'USAGE_ROUTER_TASK_VERIFIED')
  const routes = ['browse', 'browse', 'search', 'search', 'revealHide', 'copyKey', 'copyValue', 'download', 'copyAll',
    'compare', 'write', 'importAdditive']
  assert.deepEqual(tasks.map(record => record.route), routes)
  const plan = compileUsagePlan({ version: 1, workers: 1, variablesPerEnvironment: 100, blocksPerWorker: 1,
    seed: 42, paceMs: 250, warmupMs: 0, cooldownMs: 0 })
  const seen = new Set()
  for (const [i, task] of tasks.entries()) {
    const expected = plan.workers[0].actions.find(candidate => !seen.has(candidate.index) &&
      usageTaskRoute({ worker: 1, ...candidate }, { worker: 1, clipboard: 'serial' }) === routes[i])
    assert.deepEqual([task.worker, task.index, task.block, task.family, task.variant],
      [1, expected.index, expected.block, expected.family, expected.variant])
    seen.add(task.index)
  }
  const sampleCommits = sample.filter(record => record.event === 'COMMITTED')
  assert.equal(sampleCommits.length, 116)
  const collectionId = environments[2].object.id
  const path = '/api/v1/collections/' + collectionId
  const temp = sampleCommits.filter(record => record.path === path + '/variables')
  const imported = sample.filter(record => record.event === 'IMPORTED_VARIABLES')
  assert.equal(temp.length, 1)
  assert.equal(imported.length, 1)
  assert.equal(imported[0].collectionId, collectionId)
  assert.deepEqual(imported[0].objects.map(item => item.key), ['PERF_IMPORT_A', 'PERF_IMPORT_Z'])
  const newIds = [temp[0].object.id, ...imported[0].objects.map(item => item.id)]
  assert.equal(new Set(newIds).size, 3)
  assert.ok(newIds.every(id => !ids(variables).includes(id) && id !== existingVariable.id))
  assert.deepEqual(sampleCommits.filter(record => record.path === path + '/variables/bulk-delete')
    .map(record => record.object.id), newIds)
  const compares = sampleCommits.filter(record => record.path === '/api/v1/folders/' + projects[1].object.id + '/compare')
  assert.equal(compares.length, 1)
  assert.equal(compares[0].object.keys.length, 125)
  assert.deepEqual(compares[0].object.environments, environments.slice(2).map(record => record.object.id))
  assert.equal(sampleCommits.filter(record => record.path === path + '/import/apply').length, 1)
  const cleanup = records.slice(router).filter(record => record.event === 'COMMITTED')
  assert.equal(cleanup.length, 406)
  for (const [original, deleted] of [
    [variables, cleanup.filter(record => record.path.endsWith('/bulk-delete'))],
    [environments, cleanup.filter(record => record.method === 'DELETE' && record.path.startsWith('/api/v1/collections/'))],
    [projects, cleanup.filter(record => record.method === 'DELETE' && record.path.startsWith('/api/v1/folders/'))],
  ]) {
    assert.deepEqual(ids(deleted), ids(original))
  }
  assert.deepEqual([records.at(-1).event, records.at(-1).remaining], ['COMPLETE', 0])
  const actions = events.filter(event => event.event === 'ACTION')
  assert.ok(actions.every(event => event.status === 'PASS'))
  assert.deepEqual(actions.filter(event => event.fixturePhase === undefined).map(event => event.action),
    ['login', 'session_reload', 'logout', 'signed_out_reload'])
  for (const [phase, action, count] of [
    ['prepare', 'usage_create_variable', 400], ['revisit', 'usage_verify_value', 400],
    ['router_sample', 'usage_baseline_verify', 100], ['router_sample', 'usage_download_dotenv', 1],
    ['router_sample', 'usage_copy_dotenv', 1], ['router_sample', 'usage_compare', 1],
    ['router_sample', 'usage_filter_comparison', 1], ['router_sample', 'usage_write_create', 1],
    ['router_sample', 'usage_import_apply', 1], ['cleanup', 'usage_delete_variable', 400],
  ]) {
    assert.equal(actions.filter(event => event.fixturePhase === phase && event.action === action).length, count)
  }
  const evidence = JSON.stringify({ records, events })
  for (const secret of ['synthetic-1-', 'synthetic-2-', 'synthetic-write-', 'synthetic-中文', env.ENVSHELF_PASSWORD]) {
    assert.ok(!evidence.includes(secret))
  }
}

test('standalone driver against a disposable real EnvShelf HTTP target', { timeout: 840000 }, () => verifyFixture())
test('larger usage correctness against a separate disposable real EnvShelf HTTP target', { timeout: 840000 }, () => verifyFixture('large-fixture'))
test('larger usage schedule against a separate disposable real EnvShelf HTTP target', { timeout: 840000 }, () => verifyFixture('large-schedule'))

test('five measured browsers against a separate disposable real EnvShelf HTTP target', { timeout: 840000 }, () => verifyFixture('measured-cohort'))

// New scale-case budget only: preserve every previous 840s deadline and
// the shared 360s measurement admission limit. Sequential exact setup and
// cleanup for five 400-variable workers require their own finite time budget.
test('five measured 100-variable browsers against a separate disposable real EnvShelf HTTP target',
  { timeout: 2100000 }, () => verifyFixture('large-measured-cohort'))

// New duration case only; retain all existing fixed-case deadlines and gates.
test('U01-C three-block five-browser disposable integration', { timeout: 1200000 }, () => verifyFixture('u01-measured-cohort'))

// Separate serial duration case with exact large fixture preparation and cleanup.
// The case budget is new; no existing gate or deadline is changed.
test('U01-B three-block single-browser disposable integration', { timeout: 1500000 }, () => verifyFixture('u01-serial-measured-cohort'))

// Focused read-path evidence only: three sizes, two modest concurrency levels.
test('U02 bounded machine dotenv export against disposable service', { timeout: 180000 }, () => verifyFixture('u02-export'))
