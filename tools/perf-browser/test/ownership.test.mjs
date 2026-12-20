import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Ownership, workspaceRequest, assertFixture, openJournal, journalIntent, IMPORT_CONTENT } from '../src/ownership.mjs'

import { expectedComparison } from '../src/comparison.mjs'

const origin = 'http://127.0.0.1:8080'
const expected = { method: 'DELETE', path: '/api/v1/folders/7', body: { collectionCount: 0, variableCount: 0 } }
function request(path = expected.path, method = expected.method, body = expected.body, base = origin) {
  return { url: () => base + path, method: () => method, postDataJSON: () => body }
}

test('mutations require exact origin, ID, verb, and zero-count body', () => {
  assert.ok(workspaceRequest(request(), origin, expected))
  for (const req of [
    request('/api/v1/folders/8'), request(expected.path + '?x=1'), request(expected.path, 'PATCH'),
    request(expected.path, 'DELETE', { collectionCount: 1, variableCount: 0 }),
    request(expected.path, 'DELETE', { ...expected.body, extra: true }),
    request(expected.path, 'DELETE', expected.body, 'http://other.example.com'),
  ]) {
    assert.ok(!workspaceRequest(req, origin, expected))
  }
  assert.ok(!workspaceRequest(request(), origin, null))
  assert.ok(!workspaceRequest(request(), origin, 'login'))
  const unsafe = { method: 'DELETE', path: '/api/v1/users/7', body: expected.body }
  assert.ok(!workspaceRequest(request(unsafe.path), origin, unsafe))
  const nonempty = { ...expected, body: { collectionCount: 1, variableCount: 0 } }
  assert.ok(!workspaceRequest(request(expected.path, 'DELETE', nonempty.body), origin, nonempty))
})

test('only validated creation results are owned, never guessed IDs or other parents', () => {
  const owned = new Ownership()
  const p = owned.addProject({ id: 7, name: 'synthetic-a', collectionCount: 0, variableCount: 0 }, 'synthetic-a')
  const b = owned.addProject({ id: 8, name: 'synthetic-b', collectionCount: 0, variableCount: 0 }, 'synthetic-b')
  assert.throws(() => owned.project({ ...p }), { code: 'OWNERSHIP_MISMATCH' })
  assert.throws(() => owned.addProject({ id: 7, name: 'synthetic-a', collectionCount: 0, variableCount: 0 }, 'synthetic-a'), { code: 'OWNERSHIP_MISMATCH' })
  assert.throws(() => owned.addEnvironment({ id: 10, name: 'dev', folderId: 8, variableCount: 0 }, p, 'dev'), { code: 'OWNERSHIP_MISMATCH' })
  const e = owned.addEnvironment({ id: 10, name: 'dev', folderId: 7, variableCount: 0 }, p, 'dev')
  assert.throws(() => owned.environment(e, b), { code: 'OWNERSHIP_MISMATCH' })
  assert.throws(() => owned.emptyProject(p), { code: 'OWNERSHIP_MISMATCH' })
  owned.environments.delete(e.id)
  owned.emptyProject(p)
  assert.throws(() => owned.addEnvironment({ id: 10, name: 'dev', folderId: 7, variableCount: 0 }, p, 'dev'), { code: 'OWNERSHIP_MISMATCH' })
})

test('fixture-only guard and exclusive append-only journal retain unresolved intent', async () => {
  assert.throws(() => assertFixture({ origin: 'https://test.example.com' }, 'journal'), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  assert.throws(() => assertFixture({ origin }, ''), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  assertFixture({ origin }, 'journal')
  const dir = await mkdtemp(join(tmpdir(), 'envshelf-ownership-'))
  const path = join(dir, 'journal.jsonl')
  try {
    const journal = await openJournal(path, 'synthetic-run', origin)
    await journal.write({ event: 'INTENT', ...expected })
    await journal.close()
    await assert.rejects(openJournal(path, 'other-run', origin), { code: 'EEXIST' })
    const records = (await readFile(path, 'utf8')).trim().split('\n').map(JSON.parse)
    assert.deepEqual(records.map(x => x.event), ['BEGIN', 'INTENT'])
    assert.equal(records[1].path, expected.path)
    assert.ok(!JSON.stringify(records).includes(origin))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('variable permits require exact scoped ID, purpose and body; never permit bulk foreign IDs', () => {
  const add = { method: 'POST', path: '/api/v1/collections/10/variables',
    body: { key: 'PERF_ALPHA', remark: 'fixture', value: 'synthetic-value' } }
  assert.ok(workspaceRequest(request(add.path, add.method, add.body), origin, add))
  assert.ok(!workspaceRequest(request('/api/v1/collections/11/variables', add.method, add.body), origin, add))
  const reveal = { method: 'POST', path: '/api/v1/variables/12/reveal', body: { purpose: 'copy' } }
  assert.ok(workspaceRequest(request(reveal.path, reveal.method, reveal.body), origin, reveal))
  assert.ok(!workspaceRequest(request(reveal.path, reveal.method, { purpose: 'edit' }), origin, reveal))
  assert.ok(!workspaceRequest(request('/api/v1/collections/10/reveal', reveal.method, reveal.body), origin, reveal))
  const bulk = { method: 'POST', path: '/api/v1/collections/10/variables/bulk-delete', body: { ids: [12] } }
  assert.ok(workspaceRequest(request(bulk.path, bulk.method, bulk.body), origin, bulk))
  assert.ok(!workspaceRequest(request(bulk.path, bulk.method, { ids: [13] }), origin, bulk))
  const unsafeBulk = { ...bulk, body: { ids: [12, 13] } }
  assert.ok(!workspaceRequest(request(bulk.path, bulk.method, unsafeBulk.body), origin, unsafeBulk))
  const patch = { method: 'PATCH', path: '/api/v1/variables/12', body: { value: 'new-synthetic' } }
  assert.ok(workspaceRequest(request(patch.path, patch.method, patch.body), origin, patch))
  assert.ok(!workspaceRequest(request(patch.path, patch.method, { value: 'other' }), origin, patch))
  assert.deepEqual(journalIntent(add), { event: 'INTENT', method: add.method, path: add.path,
    body: { key: 'PERF_ALPHA' }, valueProvided: true, remarkProvided: true })
  assert.ok(!JSON.stringify(journalIntent(patch)).includes('new-synthetic'))
})

test('variable ownership binds exact created ID to owned environment and prevents cascades', () => {
  const owned = new Ownership()
  const p = owned.addProject({ id: 7, name: 'fixture', collectionCount: 0, variableCount: 0 }, 'fixture')
  const e = owned.addEnvironment({ id: 10, name: 'dev', folderId: p.id, variableCount: 0 }, p, 'dev')
  const other = owned.addEnvironment({ id: 11, name: 'test', folderId: p.id, variableCount: 0 }, p, 'test')
  const data = { id: 12, collectionId: e.id, key: 'PERF_ALPHA', remark: 'fixture' }
  const v = owned.addVariable(data, p, e, data.key, data.remark)
  assert.throws(() => owned.variable({ ...v }, p, e), { code: 'OWNERSHIP_MISMATCH' })
  assert.throws(() => owned.variable(v, p, other), { code: 'OWNERSHIP_MISMATCH' })
  assert.throws(() => owned.addVariable({ ...data, id: 13, collectionId: 11 }, p, e, data.key, data.remark), { code: 'OWNERSHIP_MISMATCH' })
  assert.throws(() => owned.emptyEnvironment(e, p), { code: 'OWNERSHIP_MISMATCH' })
  owned.variables.delete(v.id)
  owned.emptyEnvironment(e, p)
  assert.throws(() => owned.addVariable(data, p, e, data.key, data.remark), { code: 'OWNERSHIP_MISMATCH' })
})

test('dotenv permits are exact, bounded and redacted', () => {
  const preview = { method: 'POST', path: '/api/v1/collections/10/import/preview',
    body: { mode: 'merge_overwrite', content: IMPORT_CONTENT } }
  assert.ok(workspaceRequest(request(preview.path, preview.method, preview.body), origin, preview))
  assert.ok(!workspaceRequest(request('/api/v1/collections/11/import/preview', 'POST', preview.body), origin, preview))
  for (const body of [{ ...preview.body, mode: 'replace_all' }, { ...preview.body, content: 'FOREIGN=secret' }]) {
    const invalid = { ...preview, body }
    assert.ok(!workspaceRequest(request(invalid.path, 'POST', body), origin, invalid))
  }
  const apply = { method: 'POST', path: '/api/v1/collections/10/import/apply',
    body: { ...preview.body, previewToken: 'espt_example.signature' } }
  assert.ok(workspaceRequest(request(apply.path, 'POST', apply.body), origin, apply))
  assert.ok(!workspaceRequest(request(apply.path, 'POST', { ...apply.body, previewToken: 'espt_other.signature' }), origin, apply))
  const invalid = { ...apply, body: { ...apply.body, previewToken: 'missing' } }
  assert.ok(!workspaceRequest(request(invalid.path, 'POST', invalid.body), origin, invalid))
  const evidence = JSON.stringify(journalIntent(apply))
  assert.ok(!evidence.includes('espt_example') && !evidence.includes('synthetic-中文'))
  const download = { method: 'GET', path: '/api/v1/collections/10/export', body: null }
  assert.ok(workspaceRequest(request(download.path, 'GET', null), origin, download))
  assert.ok(!workspaceRequest(request(download.path + '?other=1', 'GET', null), origin, download))
  assert.ok(!workspaceRequest(request('/api/v1/collections/11/export', 'GET', null), origin, download))
})

test('comparison permits exactly two distinct IDs and exact ordered request', () => {
  const compare = { method: 'POST', path: '/api/v1/folders/7/compare', body: { ids: [10, 11] } }
  assert.ok(workspaceRequest(request(compare.path, 'POST', compare.body), origin, compare))
  for (const ids of [[11, 10], [10, 12], [10, 10], [10], [10, 11, 12]]) {
    assert.ok(!workspaceRequest(request(compare.path, 'POST', { ids }), origin, compare))
  }
  for (const ids of [[0, 11], [10, 10], [10], [10, 11, 12]]) {
    const invalid = { ...compare, body: { ids } }
    assert.ok(!workspaceRequest(request(invalid.path, 'POST', invalid.body), origin, invalid))
  }
  assert.ok(!workspaceRequest(request('/api/v1/folders/8/compare', 'POST', compare.body), origin, compare))
})

test('expected comparisons distinguish missing, empty, equal and unequal values without plaintext', () => {
  const entry = (id, value) => ({ item: { id }, value })
  const left = new Map([['B', entry(1, 'synthetic-a')], ['A', entry(2, '')], ['D', entry(3, '')], ['C', entry(4, 'same')]])
  const right = new Map([['B', entry(5, 'synthetic-b')], ['A', entry(6, '')], ['C', entry(7, 'same')], ['E', entry(8, 'right')]])
  assert.deepEqual(expectedComparison(left, right), [
    { key: 'A', ids: [2, 6], missing: false, different: false },
    { key: 'B', ids: [1, 5], missing: false, different: true },
    { key: 'C', ids: [4, 7], missing: false, different: false },
    { key: 'D', ids: [3, 0], missing: true, different: false },
    { key: 'E', ids: [0, 8], missing: true, different: false },
  ])
})


test('token permits only synthetic single-grant creation, exact revision and ID', () => {
  const create = { method: 'POST', path: '/api/v1/tokens', body: {
    name: 'perf-00000000-0000-4000-8000-000000000000-token', expiresAt: null,
    collectionIds: [10], ipWhitelist: { enabled: false, entries: [] },
  } }
  assert.ok(workspaceRequest(request(create.path, create.method, create.body), origin, create))
  for (const body of [{ ...create.body, collectionIds: [10, 11] }, { ...create.body, name: 'existing' },
    { ...create.body, ipWhitelist: { enabled: true, entries: ['192.0.2.1'] } }]) {
    assert.ok(!workspaceRequest(request(create.path, 'POST', body), origin, { ...create, body }))
  }
  assert.ok(!workspaceRequest(request(create.path, 'POST', { ...create.body, collectionIds: [11] }), origin, create))
  for (const [method, path] of [['POST', '/api/v1/tokens/12/revoke'], ['DELETE', '/api/v1/tokens/12']]) {
    const permit = { method, path, body: { revision: 2 } }
    assert.ok(workspaceRequest(request(path, method, permit.body), origin, permit))
    assert.ok(!workspaceRequest(request(path.replace('/12', '/13'), method, permit.body), origin, permit))
    assert.ok(!workspaceRequest(request(path, method, { revision: 1 }), origin, permit))
    assert.ok(!workspaceRequest(request(path, 'PATCH', permit.body), origin, { ...permit, method: 'PATCH' }))
  }
})

test('token ownership is revision-bound, secret-free and blocks environment cleanup', () => {
  const owned = new Ownership()
  const p = owned.addProject({ id: 7, name: 'fixture', collectionCount: 0, variableCount: 0 }, 'fixture')
  const e = owned.addEnvironment({ id: 10, name: 'dev', folderId: p.id, variableCount: 0 }, p, 'dev')
  const other = owned.addEnvironment({ id: 11, name: 'test', folderId: p.id, variableCount: 0 }, p, 'test')
  const data = { id: 12, name: 'fixture-token', status: 'active', revision: 1, collectionCount: 1,
    expiresAt: null, ipWhitelistEnabled: false, token: 'esat_' + 'X'.repeat(43) }
  const item = owned.addToken(data, p, e, data.name)
  assert.ok(!JSON.stringify(item).includes('esat_'))
  assert.throws(() => owned.token(item, p, other), { code: 'OWNERSHIP_MISMATCH' })
  assert.throws(() => owned.token({ ...item }, p, e), { code: 'OWNERSHIP_MISMATCH' })
  assert.throws(() => owned.deleteToken(item, p, e), { code: 'OWNERSHIP_MISMATCH' })
  assert.throws(() => owned.emptyEnvironment(e, p), { code: 'OWNERSHIP_MISMATCH' })
  assert.throws(() => owned.revokeToken({ ...data, revision: 1, status: 'revoked' }, item, p, e), { code: 'OWNERSHIP_MISMATCH' })
  owned.revokeToken({ ...data, revision: 2, status: 'revoked' }, item, p, e)
  assert.throws(() => owned.emptyEnvironment(e, p), { code: 'OWNERSHIP_MISMATCH' })
  owned.deleteToken(item, p, e)
  owned.emptyEnvironment(e, p)
  assert.throws(() => owned.addToken(data, p, e, data.name), { code: 'OWNERSHIP_MISMATCH' })
})
