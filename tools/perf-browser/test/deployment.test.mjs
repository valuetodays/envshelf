import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm, readFile, writeFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deploymentArgs, deployment } from '../src/deployment.mjs'
import { assertDeployment, assertFixture } from '../src/ownership.mjs'
import { probe } from '../src/probe.mjs'

const env = { ENVSHELF_PERF_USERNAME: 'synthetic-user', ENVSHELF_PERF_PASSWORD: 'Synthetic-secret-A1',
  ENVSHELF_PERF_TARGET: 'https://test.example.com' }
const confirmation = ['--confirm-test-target', env.ENVSHELF_PERF_TARGET]
const args = ['--plan', 'pilot.json', '--journal-dir', 'run-001']
const plan = { concurrency: 1, maxCyclesPerWorker: 1, durationMs: 1000, warmupMs: 0, cooldownMs: 0,
  scenario: { seed: 42, paceMs: 0, counts: { variables: 0, transfer: 0, comparison: 1, token_activity: 0 } } }

test('deployment requires matching explicit test origin and does not weaken fixture guards', async () => {
  for (const invalid of [args, [...args, '--confirm-test-target', 'https://other.example.com'],
    [...args, ...confirmation, ...confirmation],
    [...args, ...confirmation, '--timeout-ms'], [...args, ...confirmation, '--password', 'secret']]) {
    assert.throws(() => deploymentArgs(invalid, env))
  }
  const { config, grant } = deploymentArgs([...args, ...confirmation], env)
  assert.equal(config.origin, env.ENVSHELF_PERF_TARGET)
  assert.ok(!JSON.stringify(config).includes(env.ENVSHELF_PERF_PASSWORD))
  assert.doesNotThrow(() => assertDeployment(config, 'journal', grant))
  assert.throws(() => assertDeployment(config, 'journal', {}), { code: 'TEST_TARGET_CONFIRMATION_REQUIRED' })
  const another = deploymentArgs([...args, ...confirmation], env).config
  assert.throws(() => assertDeployment(another, 'journal', grant), { code: 'TEST_TARGET_CONFIRMATION_REQUIRED' })
  assert.throws(() => assertFixture(config, 'journal'), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  await assert.rejects(probe(config, { session: true, workspaceJournal: 'journal', launch: () => assert.fail('no launch') }),
    { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  await assert.rejects(probe(config, { session: true, workspaceJournal: 'journal', deploymentGrant: {}, launch: () => assert.fail('no launch') }),
    { code: 'TEST_TARGET_CONFIRMATION_REQUIRED' })
  assert.throws(() => deploymentArgs([...args, '--confirm-test-target', 'http://test.example.com'],
    { ...env, ENVSHELF_PERF_TARGET: 'http://test.example.com' }), { code: 'HTTP_CREDENTIALS_REQUIRE_OPT_IN' })
})

test('deployment accepts target and explicit confirmation from environment only; conflicts fail closed', () => {
  const configured = { ...env, ENVSHELF_PERF_CONFIRM_TEST_TARGET: env.ENVSHELF_PERF_TARGET }
  const { config, grant } = deploymentArgs(args, configured)
  assert.equal(config.origin, env.ENVSHELF_PERF_TARGET)
  assert.doesNotThrow(() => assertDeployment(config, 'journal', grant))
  assert.doesNotThrow(() => deploymentArgs([...args, ...confirmation], configured))
  for (const value of ['', 'https://other.example.com', 'https://test.example.com/']) {
    assert.throws(() => deploymentArgs(args, { ...configured, ENVSHELF_PERF_CONFIRM_TEST_TARGET: value }),
      { code: 'TEST_TARGET_CONFIRMATION_REQUIRED' })
  }
  assert.throws(() => deploymentArgs([...args, '--target', 'https://other.example.com'], configured),
    { code: 'TEST_TARGET_CONFIRMATION_REQUIRED' })
  assert.throws(() => deploymentArgs([...args, '--target', 'https://other.example.com',
    '--confirm-test-target', 'https://other.example.com'], configured),
    { code: 'TEST_TARGET_CONFIRMATION_REQUIRED' })
})

test('deployment validates bounded plan before evidence creation; cancellation never opens network', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-deploy-'))
  try {
    const planFile = join(dir, 'pilot.json')
    const run = join(dir, 'run')
    const argv = ['--plan', planFile, '--journal-dir', run, ...confirmation]
    const controller = new AbortController()
    controller.abort()
    for (const content of ['not json', JSON.stringify({ ...plan, concurrency: 3 }), ' '.repeat(8193)]) {
      await writeFile(planFile, content)
      await assert.rejects(deployment(argv, env, { signal: controller.signal }))
      assert.deepEqual(await readdir(dir), ['pilot.json'])
    }
    await writeFile(planFile, JSON.stringify(plan))
    const events = []
    const result = await deployment(argv, env, { signal: controller.signal, emit: event => events.push(event) })
    assert.equal(result.reason, 'CANCELLED')
    assert.equal(result.started, 0)
    const record = JSON.parse(await readFile(join(run, 'plan.json'), 'utf8'))
    assert.equal(record.mode, 'deployment')
    assert.match(record.targetHash, /^[a-f0-9]{64}$/)
    assert.equal(record.workloadId, result.workloadId)
    const report = JSON.parse(await readFile(join(run, 'report.json'), 'utf8'))
    assert.equal(report.workloadId, result.workloadId)
    assert.equal(report.actions.total, 0)
    const evidence = JSON.stringify({ record, report, events })
    for (const secret of Object.values(env)) {
      assert.ok(!evidence.includes(secret))
    }
    await assert.rejects(deployment(argv, env, { signal: controller.signal }), { code: 'EEXIST' })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})


test('optional monitoring config is validated before workload and cancellation writes separate evidence without network', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-deploy-monitoring-'))
  try {
    const planFile = join(dir, 'pilot.json')
    const run = join(dir, 'run')
    await writeFile(planFile, JSON.stringify(plan))
    const argv = ['--plan', planFile, '--journal-dir', run, ...confirmation]
    const controller = new AbortController()
    controller.abort()
    const monitoring = { ...env, ENVSHELF_PERF_PROMETHEUS_URL: 'https://monitor.example.test' }
    await assert.rejects(deployment(argv, monitoring, { signal: controller.signal }), { code: 'INVALID_PROMETHEUS_CONFIG' })
    assert.deepEqual(await readdir(dir), ['pilot.json'])
    const outcome = await deployment(argv, { ...monitoring, ENVSHELF_PERF_PROMETHEUS_INSTANCE: 'fixture:8080' },
      { signal: controller.signal })
    assert.equal(outcome.status, 'FAIL')
    assert.equal(outcome.metricsStatus, 'FAILED')
    const report = JSON.parse(await readFile(join(run, 'report.json'), 'utf8'))
    const metrics = JSON.parse(await readFile(join(run, 'metrics.json'), 'utf8'))
    assert.equal(metrics.workloadId, report.workloadId)
    assert.equal(metrics.reason, 'CANCELLED')
    assert.ok(!JSON.stringify(metrics).includes('monitor.example'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

const runtimeInfo = {
  version: 'v-trial-20261222-02', gitCommit: '0123456789abcdef0123456789abcdef01234567',
  startedAt: '2026-12-22T07:00:00.123456789Z', uptimeSeconds: 123.45,
  goVersion: 'go1.26.12', os: 'linux', arch: 'amd64',
}

test('target info accepts only bounded approved metadata, with fixed failure codes', async () => {
  const { collectTargetInfo } = await import('../src/target-info.mjs')
  const config = { ...env, origin: env.ENVSHELF_PERF_TARGET, timeoutMs: 1000 }
  const response = (value, status = 200) => new Response(JSON.stringify(value), {
    status, headers: { 'content-type': 'application/json' },
  })
  const good = await collectTargetInfo(config, { fetcher: async (url, options) => {
    assert.equal(url.href, config.origin + '/info')
    assert.equal(options.method, 'GET')
    assert.equal(options.redirect, 'manual')
    assert.equal(options.credentials, 'omit')
    assert.deepEqual(options.headers, { Accept: 'application/json' })
    return response({ ...runtimeInfo, password: env.ENVSHELF_PERF_PASSWORD })
  } })
  assert.equal(good.status, 'COMPLETE')
  assert.deepEqual(good.info, runtimeInfo)
  assert.ok(!JSON.stringify(good).includes(env.ENVSHELF_PERF_PASSWORD))
  const cases = [
    [() => response({ ...runtimeInfo, gitCommit: 'unknown' }), 'UNKNOWN_REVISION'],
    [() => response({}, 404), 'NOT_FOUND'],
    [() => response({}, 403), 'ACCESS_DENIED'],
    [() => response({}, 302), 'REDIRECT'],
    [() => response({}, 503), 'HTTP_ERROR'],
    [() => response({ ...runtimeInfo, uptimeSeconds: -1 }), 'INVALID_RESPONSE'],
    [() => response({ ...runtimeInfo, version: env.ENVSHELF_PERF_PASSWORD }), 'INVALID_RESPONSE'],
    [() => response({ ...runtimeInfo, extra: 'x'.repeat(4096) }), 'INVALID_RESPONSE'],
    [() => new Response('<html>not supported</html>'), 'INVALID_RESPONSE'],
    [() => new Response('not json', { headers: { 'content-type': 'application/json' } }), 'INVALID_RESPONSE'],
    [() => { throw new Error(env.ENVSHELF_PERF_PASSWORD) }, 'REQUEST_FAILED'],
  ]
  for (const [fetcher, reason] of cases) {
    const value = await collectTargetInfo(config, { fetcher })
    assert.equal(value.reason, reason)
    assert.ok(!JSON.stringify(value).includes(env.ENVSHELF_PERF_PASSWORD))
    if (reason !== 'UNKNOWN_REVISION') {
      assert.equal(value.info, null)
    } else {
      assert.equal(value.status, 'PARTIAL')
    }
  }
  const cancelled = AbortSignal.abort()
  const skipped = await collectTargetInfo(config, { signal: cancelled, fetcher: () => assert.fail('no request') })
  assert.equal(skipped.reason, 'CANCELLED')
})

test('deployment writes target info before workload starts; one real GET, no credentials', async () => {
  const { createServer } = await import('node:http')
  const { once } = await import('node:events')
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-deploy-info-'))
  const requests = []
  const server = createServer((request, response) => {
    requests.push({ method: request.method, url: request.url, authorization: request.headers.authorization,
      cookie: request.headers.cookie })
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify(runtimeInfo))
  })
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const origin = 'http://127.0.0.1:' + server.address().port
    const planFile = join(dir, 'pilot.json')
    const run = join(dir, 'run')
    await writeFile(planFile, JSON.stringify(plan))
    const controller = new AbortController()
    const events = []
    const result = await deployment(['--plan', planFile, '--journal-dir', run, '--confirm-test-target', origin],
      { ...env, ENVSHELF_PERF_TARGET: origin }, { signal: controller.signal, emit: event => {
        events.push(event.event)
        if (event.event === 'TARGET_INFO') {
          controller.abort()
        }
      } })
    assert.equal(result.reason, 'CANCELLED')
    assert.deepEqual(requests, [{ method: 'GET', url: '/info', authorization: undefined, cookie: undefined }])
    assert.ok(events.indexOf('TARGET_INFO') < events.indexOf('WORKLOAD_START'))
    const info = JSON.parse(await readFile(join(run, 'info.json'), 'utf8'))
    const report = JSON.parse(await readFile(join(run, 'report.json'), 'utf8'))
    assert.equal(info.workloadId, result.workloadId)
    assert.deepEqual(info.info, runtimeInfo)
    assert.deepEqual(report.targetInfo, info)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    await rm(dir, { recursive: true, force: true })
  }
})

test('Linux Docker wrapper records complete host execution and preserves failure status',
  { skip: process.platform !== 'linux' }, async () => {
  const { mkdir, copyFile, chmod } = await import('node:fs/promises')
  const { spawnSync } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-wrapper-'))
  try {
    const tool = join(dir, 'tools', 'perf-browser')
    const bin = join(dir, 'bin')
    const reports = join(dir, 'local-reports', 'perf-browser')
    await mkdir(join(tool, 'src'), { recursive: true })
    await mkdir(bin)
    await copyFile(fileURLToPath(new URL('../run-docker.sh', import.meta.url)), join(tool, 'run-docker.sh'))
    const docker = join(bin, 'docker')
    await writeFile(docker, '#!/usr/bin/env bash\nset -eu\n' +
      'if [[ "$1" == image ]]; then\n  exit 0\nfi\n' +
      '[[ "$*" == "compose run --rm -v $PWD/src:/opt/envshelf-perf/src:ro envshelf-perf" ]]\n' +
      'echo synthetic-docker-stderr >&2\n' +
      'if [[ "${MOCK_STATUS:-0}" == 0 ]]; then\n' +
      '  mkdir -p "../../local-reports/perf-browser/$PERF_RUN_ID"\n' +
      'fi\nexit "${MOCK_STATUS:-0}"\n')
    await chmod(docker, 0o700)
    const run = (id, status = '0') => spawnSync('bash', [join(tool, 'run-docker.sh')], {
      cwd: dir, encoding: 'utf8',
      env: { ...process.env, PATH: bin + ':' + process.env.PATH,
        PERF_RUN_ID: id, MOCK_STATUS: status },
    })
    const ok = run('run-success')
    assert.equal(ok.status, 0, ok.stderr)
    assert.match(ok.stderr, /synthetic-docker-stderr/)
    const evidence = JSON.parse(await readFile(join(reports, 'run-success', 'execution.json'), 'utf8'))
    assert.equal(evidence.runId, 'run-success')
    assert.equal(evidence.exitCode, 0)
    assert.ok(Number.isFinite(evidence.elapsedSeconds) && evidence.elapsedSeconds >= 0)
    assert.ok(Date.parse(evidence.endedAt) >= Date.parse(evidence.startedAt))
    assert.equal(run('run-success').status, 2)
    assert.deepEqual(JSON.parse(await readFile(join(reports, 'run-success', 'execution.json'), 'utf8')), evidence)

    const failed = run('run-failed', '7')
    assert.equal(failed.status, 7)
    const fallback = JSON.parse(await readFile(join(reports, 'run-failed.execution.json'), 'utf8'))
    assert.equal(fallback.exitCode, 7)
    assert.ok(Number.isFinite(fallback.elapsedSeconds))
    assert.ok(!(await readdir(reports)).includes('run-failed'))
    assert.equal(run('../bad').status, 2)
    assert.ok(!(await readdir(reports)).some(name => name.startsWith('.')))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})


test('matrix stages preserve the matched scenario, timing and aggregate cycle budget', async () => {
  const { workloadPlan } = await import('../src/workload.mjs')
  const paths = ['matrix-1.example.json', 'concurrent.example.json', 'matrix-5.example.json', 'matrix-10.example.json']
  const plans = await Promise.all(paths.map(async path => workloadPlan(JSON.parse(
    await readFile(new URL('../' + path, import.meta.url), 'utf8')))))
  assert.deepEqual(plans.map(p => p.concurrency), [1, 2, 5, 10])
  const persistent = await Promise.all([1, 2, 5, 10].map(async n => workloadPlan(JSON.parse(
    await readFile(new URL('../matrix-session-' + n + '.example.json', import.meta.url), 'utf8')))))
  assert.deepEqual(persistent, plans.map(p => ({ ...p, sessionMode: 'persistent' })))
  for (const p of plans) {
    assert.equal(p.concurrency * p.maxCyclesPerWorker, 240)
    assert.equal(p.execution, 'duration')
    assert.equal(p.warmupMs, 60000)
    assert.equal(p.durationMs, 300000)
    assert.equal(p.cooldownMs, 300000)
    assert.deepEqual(p.scenario, { seed: 42, paceMs: 250,
      counts: { variables: 0, transfer: 0, comparison: 1, token_activity: 1 } })
  }
})

test('Linux matrix runs sequential stages, retains host evidence and stops on failure',
  { skip: process.platform !== 'linux' }, async () => {
  const { mkdir, copyFile, chmod } = await import('node:fs/promises')
  const { spawnSync } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-matrix-'))
  try {
    const tool = join(dir, 'tools', 'perf-browser')
    const bin = join(dir, 'bin')
    const reports = join(dir, 'local-reports', 'perf-browser')
    await mkdir(join(tool, 'src'), { recursive: true })
    await mkdir(bin)
    for (const name of ['run-matrix.sh', 'run-docker.sh', 'summarize-matrix.sh', 'concurrent.example.json',
      'matrix-1.example.json', 'matrix-5.example.json', 'matrix-10.example.json',
      ...[1, 2, 5, 10].map(n => 'matrix-session-' + n + '.example.json')]) {
      await copyFile(fileURLToPath(new URL('../' + name, import.meta.url)), join(tool, name))
    }
    const docker = join(bin, 'docker')
    await writeFile(docker, [
      '#!/usr/bin/env bash',
      'set -eu',
      'if [[ "$1" == image ]]; then',
      '  exit 0',
      'fi',
      'if [[ "$1" == run ]]; then',
      '  [[ "$*" == *"--network none --read-only --cap-drop ALL"* ]]',
      '  [[ "$*" == *"matrix-summary.mjs /reports "* ]]',
      '  echo "$*" >> ../../local-reports/perf-browser/mock-summary-calls',
      '  exit 9',
      'fi',
      '[[ "$*" == "compose run --rm -v $PWD/src:/opt/envshelf-perf/src:ro envshelf-perf" ]]',
      '[[ -f "$PERF_PLAN_FILE" ]]',
      'root=../../local-reports/perf-browser',
      'mkdir "$root/mock-active"',
      'trap \'rmdir "$root/mock-active"\' EXIT',
      'printf "%s %s\\n" "$PERF_RUN_ID" "$PERF_PLAN_FILE" >> "$root/mock-calls"',
      'if [[ "$PERF_PLAN_FILE" == "${MOCK_FAIL_PLAN:-none}" ]]; then',
      '  exit 7',
      'fi',
      'mkdir "$root/$PERF_RUN_ID"',
      '',
    ].join('\n'))
    await chmod(docker, 0o700)
    const run = (id, fail = 'none', sessionMode = 'lifecycle') => spawnSync('bash', [join(tool, 'run-matrix.sh')], {
      cwd: dir, encoding: 'utf8',
      env: { ...process.env, PATH: bin + ':' + process.env.PATH, PERF_MATRIX_ID: id,
        PERF_RUN_ID: 'stale-run', PERF_PLAN_FILE: 'stale-plan.json', MOCK_FAIL_PLAN: fail,
        PERF_MATRIX_SESSION_MODE: sessionMode },
    })
    const readManifest = async id => (await readFile(join(reports, id, 'matrix.jsonl'), 'utf8'))
      .trim().split('\n').map(line => JSON.parse(line))
    const ok = run('matrix-ok')
    assert.equal(ok.status, 0, ok.stderr)
    assert.match(ok.stderr, /Summary generation failed/)
    const events = await readManifest('matrix-ok')
    assert.deepEqual(events.map(x => x.event), ['MATRIX_START', 'STAGE_START', 'STAGE_END',
      'STAGE_START', 'STAGE_END', 'STAGE_START', 'STAGE_END', 'STAGE_START', 'STAGE_END', 'MATRIX_END'])
    assert.deepEqual(events.filter(x => x.event === 'STAGE_START').map(x => x.workers), [1, 2, 5, 10])
    assert.equal(events.at(-1).status, 'COMPLETE')
    for (const n of [1, 2, 5, 10]) {
      const e = JSON.parse(await readFile(join(reports, 'matrix-ok-w' + n, 'execution.json'), 'utf8'))
      assert.equal(e.exitCode, 0)
      assert.equal(e.runId, 'matrix-ok-w' + n)
    }
    assert.equal(run('matrix-ok').status, 2)
    assert.deepEqual(await readManifest('matrix-ok'), events)
    const failed = run('matrix-fail', 'concurrent.example.json')
    assert.equal(failed.status, 7, failed.stderr)
    assert.match(failed.stderr, /Summary generation failed/)
    const stopped = await readManifest('matrix-fail')
    assert.deepEqual(stopped.filter(x => x.event === 'STAGE_START').map(x => x.workers), [1, 2])
    assert.equal(stopped.at(-1).status, 'STOPPED')
    assert.equal(stopped.at(-1).completedStages, 1)
    const fallback = JSON.parse(await readFile(join(reports, 'matrix-fail-w2.execution.json'), 'utf8'))
    assert.equal(fallback.exitCode, 7)
    assert.ok(!(await readdir(reports)).includes('matrix-fail-w5'))
    assert.equal(run('../invalid').status, 2)
    await mkdir(join(reports, '.matrix-lock'))
    assert.equal(run('locked').status, 2)
    await rm(join(reports, '.matrix-lock'), { recursive: true })
    assert.ok(!(await readdir(reports)).includes('locked'))
    await mkdir(join(reports, 'collision-w10'))
    assert.equal(run('collision').status, 2)
    assert.ok(!(await readdir(reports)).includes('collision-w1'))
    assert.equal(run('persistent', 'none', 'persistent').status, 0)
    const persistent = await readManifest('persistent')
    assert.equal(persistent[0].sessionMode, 'persistent')
    assert.deepEqual(persistent.filter(x => x.event === 'STAGE_START').map(x => x.plan),
      [1, 2, 5, 10].map(n => 'matrix-session-' + n + '.example.json'))
    assert.equal(run('invalid-mode', 'none', 'invalid').status, 2)
    const calls = (await readFile(join(reports, 'mock-calls'), 'utf8')).trim().split('\n')
    assert.deepEqual(calls, ['matrix-ok-w1 matrix-1.example.json', 'matrix-ok-w2 concurrent.example.json',
      'matrix-ok-w5 matrix-5.example.json', 'matrix-ok-w10 matrix-10.example.json',
      'matrix-fail-w1 matrix-1.example.json', 'matrix-fail-w2 concurrent.example.json',
      ...[1, 2, 5, 10].map(n => 'persistent-w' + n + ' matrix-session-' + n + '.example.json')])
    const summaries = (await readFile(join(reports, 'mock-summary-calls'), 'utf8')).trim().split('\n')
    assert.equal(summaries.length, 3)
    assert.ok(summaries.every(line => !line.includes('.env.perf')))
    assert.ok(!(await readdir(reports)).some(name => name.startsWith('.')))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('stability requires monitoring before any workload or journal creation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-stability-'))
  try {
    const planFile = join(dir, 'stability.json')
    await writeFile(planFile, await readFile(new URL('../stability-30.example.json', import.meta.url)))
    const argv = ['--plan', planFile, '--journal-dir', join(dir, 'run'), ...confirmation]
    await assert.rejects(deployment(argv, env), { code: 'MONITORING_REQUIRED' })
    assert.deepEqual(await readdir(dir), ['stability.json'])
    const controller = new AbortController()
    controller.abort()
    const outcome = await deployment(argv, { ...env, ENVSHELF_PERF_PROMETHEUS_URL: 'https://monitor.example.test',
      ENVSHELF_PERF_PROMETHEUS_INSTANCE: 'fixture:8080' }, { signal: controller.signal })
    assert.equal(outcome.status, 'FAIL')
    assert.equal(outcome.metricsStatus, 'PARTIAL')
    const evidence = JSON.parse(await readFile(join(dir, 'run', 'stability.json'), 'utf8'))
    assert.equal(evidence.status, 'PARTIAL')
    assert.equal(evidence.checks.duration, false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
