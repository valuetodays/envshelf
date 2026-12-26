import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { FIXTURE_CASES, FULL_CASE_IDS, selectFixtureCases, registerFixtureCases } from './envshelf-cases.mjs'

const expected = [
  ['standard', 'standalone driver against a disposable real EnvShelf HTTP target', 840000],
  ['large-fixture', 'larger usage correctness against a separate disposable real EnvShelf HTTP target', 840000],
  ['large-schedule', 'larger usage schedule against a separate disposable real EnvShelf HTTP target', 840000],
  ['measured-cohort', 'five measured browsers against a separate disposable real EnvShelf HTTP target', 840000],
  ['large-measured-cohort', 'five measured 100-variable browsers against a separate disposable real EnvShelf HTTP target', 2100000],
  ['u01-measured-cohort', 'U01-C three-block five-browser disposable integration', 1200000],
  ['u01-serial-measured-cohort', 'U01-B three-block single-browser disposable integration', 1500000],
  ['u02-export', 'U02 bounded machine dotenv export against disposable service', 180000],
]

test('full registry preserves exact legacy names, order and timeouts', async () => {
  assert.deepEqual(FIXTURE_CASES.map(({ id, name, timeout }) => [id, name, timeout]), expected)
  assert.deepEqual(FULL_CASE_IDS, expected.map(row => row[0]))
  assert.ok(Object.isFrozen(FIXTURE_CASES) && Object.isFrozen(FULL_CASE_IDS))
  assert.ok(FIXTURE_CASES.every(Object.isFrozen))
  const registered = [], ran = []
  registerFixtureCases((name, options, run) => registered.push({ name, options, run }), id => ran.push(id), FULL_CASE_IDS)
  assert.deepEqual(registered.map(({ name, options }) => [name, options.timeout]), expected.map(row => row.slice(1)))
  for (const entry of registered) {
    await entry.run()
  }
  assert.deepEqual(ran, FULL_CASE_IDS)
})

test('explicit subset registers only named cases in canonical order', async () => {
  const registered = [], ran = []
  const subset = registerFixtureCases((name, options, run) => registered.push({ name, options, run }),
    id => ran.push(id), ['u02-export', 'standard'])
  assert.deepEqual(subset.map(item => item.id), ['standard', 'u02-export'])
  assert.equal(registered.length, 2)
  for (const entry of registered) {
    await entry.run()
  }
  assert.deepEqual(ran, ['standard', 'u02-export'])
  assert.equal(selectFixtureCases(['u02-export']).length, 1)
})

test('invalid selections fail closed before registering or executing any case', () => {
  for (const ids of [undefined, null, [], 'standard', {}, [''], ['STANDARD'], [' standard'],
    ['standard', 'unknown'], ['standard', 'standard'], ['--test-name-pattern'], ['all'],
    ['standard', null], new Array(1), [...FULL_CASE_IDS, 'standard']]) {
    assert.throws(() => selectFixtureCases(ids), /INVALID_FIXTURE_CASE_SELECTION/)
    assert.throws(() => registerFixtureCases(() => assert.fail('registered'), () => assert.fail('executed'), ids),
      /INVALID_FIXTURE_CASE_SELECTION/)
  }
  assert.throws(() => registerFixtureCases(null, () => {}, FULL_CASE_IDS), /INVALID_FIXTURE_CASE_REGISTRATION/)
  assert.throws(() => registerFixtureCases(() => assert.fail('registered'), null, FULL_CASE_IDS), /INVALID_FIXTURE_CASE_REGISTRATION/)
})

test('selected CLI rejects invalid arguments before importing service fixtures', () => {
  const runner = fileURLToPath(new URL('./envshelf-selected.mjs', import.meta.url))
  for (const args of [[], ['unknown'], ['standard', 'standard'], ['--help'], ['standard', 'unknown']]) {
    const result = spawnSync(process.execPath, [runner, ...args], { encoding: 'utf8', timeout: 5000 })
    assert.equal(result.error, undefined)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /INVALID_FIXTURE_CASE_SELECTION/)
    assert.doesNotMatch(result.stdout, /envshelf-fixture-selection/)
  }
})
