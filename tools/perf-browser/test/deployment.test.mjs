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
