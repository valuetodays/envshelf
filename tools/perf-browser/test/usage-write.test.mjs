import assert from 'node:assert/strict'
import { test } from 'node:test'
import { expectedAdditiveImport } from '../src/transfer.mjs'

test('fixed additive import plan for empty and populated environments preserves exact keys', () => {
  assert.deepEqual(expectedAdditiveImport([]), {
    summary: { beforeCount: 0, afterCount: 2, added: 2, updated: 0, deleted: 0, unchanged: 0, skipped: 0, retained: 0 },
    items: [{ key: 'PERF_IMPORT_A', action: 'added' }, { key: 'PERF_IMPORT_Z', action: 'added' }],
  })
  const existing = [{ id: 7, key: 'PERF_USAGE_0001' }, { id: 5, key: 'PERF_USAGE_0000' }]
  assert.deepEqual(expectedAdditiveImport(existing), {
    summary: { beforeCount: 2, afterCount: 4, added: 2, updated: 0, deleted: 0, unchanged: 0, skipped: 0, retained: 2 },
    items: [{ key: 'PERF_IMPORT_A', action: 'added' }, { key: 'PERF_IMPORT_Z', action: 'added' },
      { key: 'PERF_USAGE_0000', action: 'retained' }, { key: 'PERF_USAGE_0001', action: 'retained' }],
  })
  assert.equal(existing[0].id, 7)
})

test('additive import refuses colliding keys, ambiguous identities and oversize baseline', () => {
  for (const baseline of [
    [{ id: 1, key: 'PERF_IMPORT_A' }], [{ id: 1, key: 'PERF_IMPORT_Z' }],
    [{ id: 1, key: 'A' }, { id: 2, key: 'A' }], [{ id: 1, key: 'A' }, { id: 1, key: 'B' }],
    [{ id: 0, key: 'A' }], [{ id: 1, key: null }],
    Array.from({ length: 999 }, (_, i) => ({ id: i + 1, key: 'KEY_' + i })),
  ]) {
    assert.throws(() => expectedAdditiveImport(baseline), { code: 'IMPORT_BASELINE_MISMATCH' })
  }
})
