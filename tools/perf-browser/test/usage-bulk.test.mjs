import assert from 'node:assert/strict'
import { test } from 'node:test'
import { usageFixture } from '../src/usage-plan.mjs'
import { expectedUsageDotenv } from '../src/usage-bulk.mjs'
import { expectedComparison } from '../src/comparison.mjs'

function record(key, value, id = 1) {
  return { item: { key, id }, value }
}

test('synthetic export oracle uses sorted UTF-8 LF bytes independent of row order', () => {
  const entries = [
    record('PERF_USAGE_0008_E1', 'synthetic-2-8-1', 8),
    record('PERF_USAGE_0000', 'synthetic-2-0', 1),
    record('PERF_USAGE_0005', 'synthetic-2-5-1', 5),
  ]
  assert.deepEqual(expectedUsageDotenv(entries), Buffer.from(
    'PERF_USAGE_0000=synthetic-2-0\nPERF_USAGE_0005=synthetic-2-5-1\nPERF_USAGE_0008_E1=synthetic-2-8-1\n'))
  assert.equal(entries[0].item.id, 8)
})

test('export oracle covers all planned synthetic sizes without broadening serialization', () => {
  for (const size of [10, 100, 500]) {
    for (const project of usageFixture(size)) {
      for (const environment of project.environments) {
        const entries = environment.variables.map(({ key, value }, index) => record(key, value, index + 1))
        const text = expectedUsageDotenv(entries.reverse()).toString('utf8')
        assert.equal(text.split('\n').length, size + 1)
        assert.equal(text.endsWith('\n'), true)
        assert.ok(!text.includes('\r'))
        assert.deepEqual(text.trimEnd().split('\n').map(line => line.split('=')[0]),
          environment.variables.map(item => item.key).sort())
      }
    }
  }
})

test('export oracle rejects unknown keys/values, duplicate keys or empty fixtures', () => {
  const valid = record('PERF_USAGE_0000', 'synthetic-1-0')
  for (const entries of [[], [valid, valid], [record('OTHER', 'synthetic-1-0')],
    [record('PERF_USAGE_0000', 'arbitrary\nvalue')], [record('PERF_USAGE_0000', 'synthetic-3-0')],
    [record('PERF_USAGE_0000\n', 'synthetic-1-0')], [record('PERF_USAGE_0000', 'synthetic-1-0\n')]]) {
    assert.throws(() => expectedUsageDotenv(entries), { code: 'USAGE_EXPORT_FIXTURE_MISMATCH' })
  }
})

test('populated ten-row fixture has exact comparison diversity and actual IDs', () => {
  for (const project of usageFixture(10)) {
    const records = project.environments.map((environment, i) =>
      new Map(environment.variables.map(({ key, value }, j) => [key, record(key, value, i * 10 + j + 1)])))
    const rows = expectedComparison(...records)
    assert.equal(rows.length, 13)
    assert.equal(rows.filter(r => !r.missing && !r.different).length, 5)
    assert.equal(rows.filter(r => r.different).length, 2)
    assert.equal(rows.filter(r => r.missing).length, 6)
    assert.deepEqual(rows.find(r => r.key === 'PERF_USAGE_0005'), {
      key: 'PERF_USAGE_0005', ids: [6, 16], missing: false, different: true,
    })
  }
})
