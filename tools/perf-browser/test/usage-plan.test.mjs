import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileUsagePlan, usageFixture, USAGE_WEIGHTS } from '../src/usage-plan.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const cli = join(root, 'src', 'usage-plan-cli.mjs')
const serial = JSON.parse(readFileSync(join(root, 'usage-serial.example.json')))
const parallel = JSON.parse(readFileSync(join(root, 'usage-parallel.example.json')))
const tally = actions => Object.fromEntries(Object.keys(USAGE_WEIGHTS).map(key =>
  [key, actions.filter(action => action.family === key).length]))

test('all blocks contain exact confirmed weights and sequential identities', () => {
  for (const example of [serial, parallel]) {
    const plan = compileUsagePlan({ ...example, blocksPerWorker: 3 })
    assert.equal(plan.totalPlannedActions, example.workers * 300)
    for (const worker of plan.workers) {
      assert.deepEqual(worker.actions.map(action => action.index), Array.from({ length: 300 }, (_, i) => i + 1))
      for (let block = 1; block <= 3; block += 1) {
        assert.deepEqual(tally(worker.actions.filter(action => action.block === block)), USAGE_WEIGHTS)
      }
    }
  }
})

test('same plan is reproducible; seed and worker change the ordering', () => {
  const plan = compileUsagePlan(parallel)
  assert.deepEqual(plan, compileUsagePlan(parallel))
  assert.notDeepEqual(plan.workers[0].actions, compileUsagePlan({ ...parallel, seed: 43 }).workers[0].actions)
  assert.notDeepEqual(plan.workers[0].actions, plan.workers[1].actions)
})

test('clipboard only in serial; parallel uses reveal and download', () => {
  assert.ok(compileUsagePlan(serial).workers[0].actions.some(action => action.variant === 'copy_all'))
  for (const worker of compileUsagePlan(parallel).workers) {
    assert.ok(!worker.actions.some(action => action.variant.startsWith('copy')))
    assert.equal(worker.actions.filter(action => action.variant === 'download').length, 10)
    assert.equal(worker.actions.filter(action => action.variant === 'reveal_hide').length, 20)
  }
})

test('phase metadata is planned only; setup and cleanup never measured', () => {
  const plan = compileUsagePlan(serial)
  assert.equal(plan.execution, 'offline-plan-only')
  assert.deepEqual(plan.phases.map(p => p.name), ['prepare', 'warmup', 'measure', 'cooldown', 'cleanup'])
  assert.deepEqual(plan.phases.filter(p => p.measured).map(p => p.name), ['measure'])
  assert.equal(plan.totalPlannedActions, 100)
  assert.equal(plan.fixture.totalInitialVariables, 400)
  assert.match(plan.fixture.logicalSha256, /^[a-f0-9]{64}$/)
  assert.ok(!JSON.stringify(plan).includes('synthetic-'))
})

for (const size of [10, 100, 500]) {
  test('bounded fixture size ' + size + ' has unique keys and comparison diversity', () => {
    const fixture = usageFixture(size)
    assert.equal(fixture.length, 2)
    for (const project of fixture) {
      assert.equal(project.environments.length, 2)
      const [left, right] = project.environments.map(env => new Map(env.variables.map(v => [v.key, v.value])))
      assert.equal(left.size, size)
      assert.equal(right.size, size)
      assert.ok([...left].some(([k, v]) => right.get(k) === v))
      assert.ok([...left].some(([k, v]) => right.has(k) && right.get(k) !== v))
      assert.ok([...left].some(([k]) => !right.has(k)))
      assert.ok([...right].some(([k]) => !left.has(k)))
    }
    assert.deepEqual(fixture, usageFixture(size))
  })
}

test('strict bounded schema rejects unsupported profiles, sizes, counts and credentials', () => {
  for (const input of [null, [], {}, { ...serial, target: 'https://invalid.test' },
    { ...serial, username: 'private' }, { ...serial, workers: 2 }, { ...serial, version: 2 },
    { ...serial, variablesPerEnvironment: 1000 }, { ...parallel, variablesPerEnvironment: 500 },
    { ...serial, blocksPerWorker: 4 }, { ...serial, seed: -1 }, { ...serial, seed: 2 ** 32 },
    { ...serial, paceMs: 0 }, { ...serial, warmupMs: 60001 },
    { ...serial, cooldownMs: 300001 }, { ...serial, blocksPerWorker: '1' }]) {
    assert.throws(() => compileUsagePlan(input), { code: 'INVALID_USAGE_PLAN' })
  }
})

test('CLI emits exact offline plan; invalid input cannot leak fields or path', () => {
  const output = execFileSync(process.execPath, [cli, join(root, 'usage-serial.example.json')], { encoding: 'utf8' })
  assert.deepEqual(JSON.parse(output), compileUsagePlan(serial))
  const dir = mkdtempSync(join(tmpdir(), 'envshelf-usage-'))
  try {
    const path = join(dir, 'private.json')
    for (const data of ['{bad', JSON.stringify({ ...serial, password: 'private-marker' }), ' '.repeat(8193)]) {
      writeFileSync(path, data)
      const result = spawnSync(process.execPath, [cli, path], { encoding: 'utf8' })
      assert.equal(result.status, 1)
      assert.equal(result.stdout, '')
      assert.deepEqual(JSON.parse(result.stderr), { event: 'ERROR', code: 'INVALID_USAGE_PLAN' })
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
