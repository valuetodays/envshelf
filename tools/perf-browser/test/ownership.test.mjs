import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Ownership, workspaceRequest, assertFixture, openJournal } from '../src/ownership.mjs'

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
