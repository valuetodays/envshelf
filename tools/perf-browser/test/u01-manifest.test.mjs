import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileU01Manifest } from '../src/u01-manifest.mjs'
import { compileUsagePlan, USAGE_WEIGHTS } from '../src/usage-plan.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const cli = join(root, 'src', 'u01-manifest-cli.mjs')
const examplePath = join(root, 'usage-u01.example.json')
const example = JSON.parse(readFileSync(examplePath))
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')

test('four closed profiles compile complete deterministic blocks and exact historical ownership', () => {
  for (const [profile, workers, size] of [['U01-A', 1, 10], ['U01-B', 1, 100], ['U01-C', 5, 10], ['U01-D', 5, 100]]) {
    const result = compileU01Manifest({ ...example, profile })
    assert.equal(result.plan.config.workers, workers)
    assert.equal(result.plan.config.variablesPerEnvironment, size)
    assert.equal(result.plan.totalPlannedActions, workers * 300)
    assert.deepEqual(result.ownership, { projects: workers * 2, environments: workers * 4,
      initialVariables: workers * 4 * size, temporaryVariables: workers * 60,
      historicalVariables: workers * 4 * size + workers * 60 })
    for (const worker of result.plan.workers) {
      for (let block = 1; block <= 3; block += 1) {
        const actions = worker.actions.filter(action => action.block === block)
        assert.deepEqual(Object.fromEntries(Object.keys(USAGE_WEIGHTS).map(key =>
          [key, actions.filter(action => action.family === key).length])), USAGE_WEIGHTS)
      }
    }
    assert.equal(result.plan.clipboard, workers === 1 ? 'serial' : 'disabled')
  }
})

test('one and three blocks remain bounded; measurement excludes setup and cleanup', () => {
  for (const blocksPerWorker of [1, 3]) {
    const result = compileU01Manifest({ ...example, blocksPerWorker, targetMeasureMs: 600000, measureLimitMs: 600000 })
    assert.equal(result.plan.totalPlannedActions, 500 * blocksPerWorker)
    assert.equal(result.measurement.minimumPacingMs, (100 * blocksPerWorker - 1) * example.paceMs)
    assert.deepEqual(result.measurement.requiredMeasuredRangeMs, [600000, 900000])
    assert.equal(result.measurement.completeBlocksRequired, true)
    assert.deepEqual(result.plan.phases.filter(p => p.measured).map(p => p.name), ['measure'])
  }
})

test('canonical manifest hash binds target, monitor, timing and exact plan without key-order dependence', () => {
  const first = compileU01Manifest(example)
  const reverse = value => Object.fromEntries(Object.entries(value).reverse())
  const reordered = reverse({ ...example, target: reverse(example.target), monitor: reverse(example.monitor) })
  assert.deepEqual(compileU01Manifest(reordered), first)
  const { manifestSha256, ...body } = first
  assert.equal(manifestSha256, hash(body))
  assert.equal(first.planSha256, hash(first.plan))
  const target = compileU01Manifest({ ...example, target: { ...example.target, revision: '1'.repeat(40) } })
  assert.equal(target.planSha256, first.planSha256)
  assert.notEqual(target.manifestSha256, manifestSha256)
  const monitor = compileU01Manifest({ ...example, monitor: { ...example.monitor, labelsSha256: '2'.repeat(64) } })
  assert.notEqual(monitor.manifestSha256, manifestSha256)
  assert.notEqual(compileU01Manifest({ ...example, targetMeasureMs: 800000 }).manifestSha256, manifestSha256)
  assert.notEqual(compileU01Manifest({ ...example, seed: 43 }).planSha256, first.planSha256)
})

test('manifest never authorizes or claims preflight, calibration or actual measurement', () => {
  const result = compileU01Manifest(example)
  assert.equal(result.execution, 'offline-manifest-only')
  assert.equal(result.authorization, 'NOT_GRANTED')
  assert.equal(result.preflight.status, 'REQUIRED_NOT_RUN')
  assert.equal(result.measurement.calibration, 'REQUIRED_NOT_RUN')
  for (const required of ['OWNER_AUTHORIZED_ISOLATED_TARGET', 'OWNER_AUTHORIZED_WORKLOAD',
    'FRESH_VOLUME_NO_PRODUCTION_DATA', 'READ_ONLY_PROMETHEUS_EXACT_LABELS_AND_COVERAGE',
    'COMPLETE_BLOCKS_AND_SAFE_CLEANUP']) {
    assert.ok(result.preflight.requirements.includes(required))
  }
  assert.ok(!JSON.stringify(result).includes('synthetic-'))
  assert.equal(result.status, undefined)
})

test('missing permissions, extra controls, incompatible profile and credential fields fail closed', () => {
  const { monitor, ...missingMonitor } = example
  for (const input of [undefined, null, [], {}, missingMonitor, { ...example, version: 2 },
    { ...example, profile: 'U01-E' }, { ...example, profile: '__proto__' },
    { ...example, workers: 1 }, { ...example, variablesPerEnvironment: 500 },
    { ...example, authorization: 'GRANTED' }, { ...example, preflight: { status: 'PASS' } },
    { ...example, username: 'secret' }, { ...example, password: 'secret' },
    { ...example, target: { ...example.target, url: 'https://private.test' } },
    { ...example, monitor: { ...monitor, token: 'secret' } }]) {
    assert.throws(() => compileU01Manifest(input), { code: 'INVALID_U01_MANIFEST' })
  }
})

test('invalid or conflicting duration, block, seed and pacing controls fail closed', () => {
  for (const patch of [{ blocksPerWorker: 0 }, { blocksPerWorker: 4 }, { blocksPerWorker: '3' },
    { targetMeasureMs: 599999 }, { targetMeasureMs: 900001 }, { targetMeasureMs: '750000' },
    { measureLimitMs: 749999 }, { measureLimitMs: 900001 }, { measureLimitMs: Infinity },
    { paceMs: 249 }, { paceMs: 2001 }, { seed: -1 }, { seed: 2 ** 32 },
    { warmupMs: 60001 }, { cooldownMs: 300001 }]) {
    assert.throws(() => compileU01Manifest({ ...example, ...patch }), { code: 'INVALID_U01_MANIFEST' })
  }
})

test('target and monitor must be exact, bounded, unverified identities, never raw origins', () => {
  for (const target of [null, {}, { ...example.target, scope: 'production' },
    { ...example.target, originSha256: 'https://private.test' }, { ...example.target, imageDigest: 'latest' },
    { ...example.target, revision: 'main' }, { ...example.target, volumeSha256: 'd' }]) {
    assert.throws(() => compileU01Manifest({ ...example, target }), { code: 'INVALID_U01_MANIFEST' })
  }
  for (const monitor of [null, {}, { ...example.monitor, originSha256: 'http://private.test' },
    { ...example.monitor, labelsSha256: 'ABC' }]) {
    assert.throws(() => compileU01Manifest({ ...example, monitor }), { code: 'INVALID_U01_MANIFEST' })
  }
})

test('non-JSON properties and accessors rejected without invoking a getter', () => {
  let called = false
  const input = { ...example }
  Object.defineProperty(input, 'profile', { enumerable: true, get() { called = true; return 'U01-A' } })
  assert.throws(() => compileU01Manifest(input), { code: 'INVALID_U01_MANIFEST' })
  assert.equal(called, false)
  assert.throws(() => compileU01Manifest({ ...example, [Symbol('extra')]: true }), { code: 'INVALID_U01_MANIFEST' })
})

test('offline CLI matches the pure manifest and redacts invalid input and paths', () => {
  assert.deepEqual(JSON.parse(execFileSync(process.execPath, [cli, examplePath], { encoding: 'utf8' })),
    compileU01Manifest(example))
  const dir = mkdtempSync(join(tmpdir(), 'envshelf-u01-'))
  try {
    const path = join(dir, 'private-marker.json')
    for (const data of ['{bad', JSON.stringify({ ...example, credential: 'PRIVATE_MARKER' }), ' '.repeat(8193)]) {
      writeFileSync(path, data)
      const result = spawnSync(process.execPath, [cli, path], { encoding: 'utf8' })
      assert.equal(result.status, 1)
      assert.equal(result.stdout, '')
      assert.deepEqual(JSON.parse(result.stderr), { event: 'ERROR', code: 'INVALID_U01_MANIFEST' })
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})


test('owner-approved U01-C 2050ms cadence is exact and does not extend other profiles', () => {
  const input = { ...example, profile: 'U01-C', blocksPerWorker: 3, seed: 42, paceMs: 2050,
    warmupMs: 1000, cooldownMs: 1000, targetMeasureMs: 600000, measureLimitMs: 900000 }
  const manifest = compileU01Manifest(input)
  assert.equal(manifest.plan.totalPlannedActions, 1500)
  assert.equal(manifest.measurement.minimumPacingMs, 612950)
  assert.deepEqual(manifest.measurement.requiredMeasuredRangeMs, [600000, 900000])
  assert.equal(manifest.measurement.admissionLimitMs, 900000)
  assert.deepEqual(compileUsagePlan(manifest.plan.config), manifest.plan)
  for (const patch of [{ profile: 'U01-A' }, { profile: 'U01-B' }, { profile: 'U01-D' },
    { blocksPerWorker: 2 }, { seed: 43 }, { paceMs: 2049 }, { paceMs: 2051 }, { warmupMs: 999 },
    { cooldownMs: 999 }]) {
    assert.throws(() => compileU01Manifest({ ...input, ...patch }), { code: 'INVALID_U01_MANIFEST' })
  }
})
