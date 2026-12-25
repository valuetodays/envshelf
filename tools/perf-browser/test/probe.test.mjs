import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { parseConfig } from '../src/config.mjs'
import { allowedRequest, probe, probeUsageFixture, probeUsageSchedule, probeLargeUsageFixture, probeLargeUsageSchedule, probeUsageSessionCohort, probeUsageOwnedCohort, probeUsageMeasuredCohort, probeLargeUsageMeasuredCohort, probeU01FixtureCohort } from '../src/probe.mjs'

import { runUsageSessionCohort } from '../src/usage-session-cohort.mjs'
import { runUsageOwnedCohort } from '../src/usage-owned-cohort.mjs'

const config = parseConfig(['--target', 'https://test.example.com'])
test('request policy allows same-origin reads but not mutating/cross-origin requests', () => {
  for (const method of ['GET', 'HEAD', 'OPTIONS']) {
    assert.equal(allowedRequest('https://test.example.com/api/v1/auth/me', method, config.origin), true)
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal(allowedRequest(config.target, method, config.origin), false)
  }
  for (const url of ['https://other.example.com', 'http://test.example.com', 'https://test.example.com:8443', 'bad']) {
    assert.equal(allowedRequest(url, 'GET', config.origin), false)
  }
})

test('launch failure returns bounded evidence without raw error text', async () => {
  const events = []
  const result = await probe(config, {
    launch: async () => { throw new Error('private synthetic error') },
    emit: event => events.push(event),
  })
  assert.equal(result.code, 'BROWSER_LAUNCH_FAILED')
  assert.equal(result.status, 'FAIL')
  assert.equal(events[0].event, 'START')
  assert.equal(events[1].event, 'END')
  assert.equal(events[0].runId, events[1].runId)
  assert.ok(result.elapsedMs >= 0)
  assert.ok(Date.parse(result.endedAt) >= Date.parse(result.startedAt))
  assert.ok(!JSON.stringify(events).includes('private synthetic error'))
})

test('context initialization and cleanup errors still close browser', async () => {
  const closed = []
  const result = await probe(config, {
    launch: async () => ({
      newContext: async () => ({
        route: async () => { throw new Error('synthetic failure') },
        close: async () => { closed.push('context'); throw new Error('synthetic close failure') },
      }),
      close: async () => { closed.push('browser') },
    }),
  })
  assert.equal(result.code, 'CLEANUP_FAILED')
  assert.deepEqual(closed, ['context', 'browser'])
})

test('authentication permits only the current exact same-origin POST action', async () => {
  const { sessionRequest } = await import('../src/session.mjs')
  const url = config.origin + '/api/v1/auth/login'
  assert.ok(sessionRequest(url, 'POST', config.origin, 'login'))
  assert.ok(!sessionRequest(url, 'POST', config.origin, null))
  assert.ok(!sessionRequest(url, 'POST', config.origin, 'logout'))
  assert.ok(!sessionRequest(url + '?x=1', 'POST', config.origin, 'login'))
  assert.ok(!sessionRequest(url, 'GET', config.origin, 'login'))
  assert.ok(!sessionRequest('https://other.example.com/api/v1/auth/login', 'POST', config.origin, 'login'))
  assert.ok(!sessionRequest(config.origin + '/api/v1/users', 'POST', config.origin, 'login'))
})

test('network observer classifies only target API requests, bounds and redacts records', async () => {
  const { EventEmitter } = await import('node:events')
  const { observeNetwork, NETWORK_LIMIT } = await import('../src/network.mjs')
  const context = new EventEmitter()
  let clock = 0
  const finish = observeNetwork(context, config.origin, { now: () => clock, utc: () => '2026-12-21T00:00:00.000Z' })
  const req = (url, method = 'GET') => ({ url: () => url, method: () => method })
  const secret = req(config.origin + '/api/v1/folders/72/compare?private=secret', 'POST')
  context.emit('request', secret)
  clock = 50
  context.emit('response', { request: () => secret, status: () => 200 })
  context.emit('requestfinished', secret)
  const aborted = req(config.origin + '/api/v1/tokens/99')
  aborted.failure = () => ({ errorText: 'net::ERR_ABORTED' })
  context.emit('request', aborted)
  context.emit('requestfailed', aborted)
  context.emit('request', req('https://other.example.com/api/v1/auth/me'))
  context.emit('request', req(config.origin + '/assets/app.js'))
  for (let i = 0; i < NETWORK_LIMIT; i++) {
    context.emit('request', req(config.origin + '/api/v1/unknown-secret'))
  }
  const evidence = finish()
  assert.equal(evidence.records.length, 2)
  assert.equal(evidence.records[0].group, 'compare')
  assert.equal(evidence.records[0].elapsedMs, 50)
  assert.equal(evidence.records[0].outcome, '2xx')
  assert.equal(evidence.records[0].statusCode, 200)
  assert.equal(evidence.records[1].outcome, 'failed')
  assert.equal(evidence.records[1].failureKind, 'aborted')
  assert.equal(evidence.unfinished, NETWORK_LIMIT - 2)
  assert.equal(evidence.dropped, 2)
  assert.equal(context.listenerCount('request'), 0)
  assert.doesNotMatch(JSON.stringify(evidence), /secret|example.com|\/api\/|72|99/)
})

test('network failure kinds are finite and distinct from HTTP responses', async () => {
  const { EventEmitter } = await import('node:events')
  const { observeNetwork } = await import('../src/network.mjs')
  const context = new EventEmitter()
  const finish = observeNetwork(context, config.origin)
  const request = { url: () => config.origin + '/api/v1/folders', method: () => 'GET' }
  for (const errorText of ['net::ERR_CONNECTION_TIMED_OUT', 'net::ERR_CONNECTION_RESET',
    'net::ERR_NAME_NOT_RESOLVED', 'net::ERR_CERT_INVALID', 'private-secret', null]) {
    const item = { ...request, failure: () => errorText ? { errorText } : null }
    context.emit('request', item)
    context.emit('requestfailed', item)
  }
  context.emit('request', request)
  context.emit('response', { request: () => request, status: () => 503 })
  context.emit('requestfinished', request)
  const { records } = finish()
  assert.deepEqual(records.map(r => r.failureKind), ['timeout', 'connection', 'dns', 'tls', 'other', 'other', undefined])
  assert.equal(records.at(-1).outcome, '5xx')
  assert.equal(records.at(-1).statusCode, 503)
  assert.doesNotMatch(JSON.stringify(records), /private-secret|net::/)
})

test('persistent worker never retries a failed browser launch and reports skipped finalization', async () => {
  const { persistentProbe } = await import('../src/probe.mjs')
  const worker = persistentProbe({ ...config, origin: 'http://127.0.0.1:8080',
    target: 'http://127.0.0.1:8080/', username: 'synthetic-user', password: 'Synthetic-pass-A1' })
  let launches = 0
  const inputs = { session: true, workspaceJournal: 'synthetic-journal.jsonl',
    launch: async () => { launches += 1; throw new Error('private synthetic failure') } }
  const first = await worker.cycle(inputs)
  assert.equal(first.code, 'BROWSER_LAUNCH_FAILED')
  await assert.rejects(worker.cycle(inputs), { code: 'WORKSPACE_SESSION_REQUIRED' })
  const finalized = await worker.close()
  assert.equal(finalized.status, 'FAIL')
  assert.equal(finalized.code, 'SESSION_FINALIZATION_SKIPPED')
  assert.equal(finalized.actions.length, 0)
  assert.equal(launches, 1)
  await assert.rejects(worker.close(), { code: 'WORKSPACE_SESSION_REQUIRED' })
})

test('usage fixture rejects remote, malformed target and unapproved options before launch', async () => {
  const credentials = { username: 'synthetic-user', password: 'Synthetic-pass-A1' }
  const local = { ...config, ...credentials, origin: 'http://127.0.0.1:8080', target: 'http://127.0.0.1:8080/' }
  await assert.rejects(probeUsageFixture({ ...config, ...credentials }, { workspaceJournal: 'never-created.jsonl' }),
    { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  await assert.rejects(probeUsageFixture({ ...local, target: config.target }, { workspaceJournal: 'never-created.jsonl' }),
    { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  for (const inputs of [{}, null, { workspaceJournal: '' }, { workspaceJournal: '  ' },
    { workspaceJournal: 'never-created.jsonl', emit: true }, { workspaceJournal: 'never-created.jsonl', deploymentGrant: {} },
    { workspaceJournal: 'never-created.jsonl', variablesPerEnvironment: 1000 }]) {
    await assert.rejects(probeUsageFixture(local, inputs), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
})

test('browser selection accepts only the exact project and allowed environment state', async () => {
  const { hasExpectedSelection } = await import('../src/workspace.mjs')
  function matches(entries, expected) {
    const storage = { ...entries, getItem: key => entries[key] }
    const predicate = runInNewContext('(' + hasExpectedSelection.toString() + ')', { sessionStorage: storage })
    return predicate(expected)
  }
  const entry = (project, env) => ({ 'envshelf.selection.1': JSON.stringify([project, env]) })
  // Pinned Trial has no environment until explicitly clicked; newer UI
  // selects its first environment. Neither admits arbitrary owned or foreign IDs.
  assert.ok(matches(entry(12, 0), [12, [0, 34]]))
  assert.ok(matches(entry(12, 34), [12, [0, 34]]))
  assert.ok(!matches(entry(13, 34), [12, [0, 34]]))
  assert.ok(!matches(entry(12, 35), [12, [0, 34]]))
  assert.ok(!matches(entry(12, 0), [12, [34]]))
  assert.ok(matches(entry(12, 34), [12, [34]]))
  assert.ok(!matches({}, [12, [34]]))
  assert.ok(!matches({ ...entry(12, 34), 'envshelf.selection.2': '[12,34]' }, [12, [34]]))
})


test('scheduled usage entry is closed and rejects non-fixture inputs before launch', async () => {
  const credentials = { username: 'synthetic-user', password: 'Synthetic-pass-A1' }
  const local = { ...config, ...credentials, origin: 'http://127.0.0.1:8080', target: 'http://127.0.0.1:8080/' }
  const journal = { workspaceJournal: 'never-created.jsonl' }
  for (const target of [{ ...config, ...credentials }, { ...local, target: config.target }]) {
    await assert.rejects(probeUsageSchedule(target, journal), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
  for (const inputs of [null, {}, { ...journal, launch: () => {} }, { ...journal, deploymentGrant: {} },
    { ...journal, plan: {} }, { ...journal, measureLimitMs: 1 }, { ...journal, signal: {} }, { ...journal, emit: true }]) {
    await assert.rejects(probeUsageSchedule(local, inputs), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
})

test('larger usage fixture is fixed and rejects remote or caller-selected size before launch', async () => {
  const credentials = { username: 'synthetic-user', password: 'Synthetic-pass-A1' }
  const local = { ...config, ...credentials, origin: 'http://127.0.0.1:8080', target: 'http://127.0.0.1:8080/' }
  const journal = { workspaceJournal: 'never-created.jsonl' }
  for (const target of [{ ...config, ...credentials }, { ...local, target: config.target }]) {
    await assert.rejects(probeLargeUsageFixture(target, journal), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
  for (const inputs of [null, {}, { ...journal, variablesPerEnvironment: 100 }, { ...journal, variablesPerEnvironment: 500 },
    { ...journal, workers: 5 }, { ...journal, plan: {} }, { ...journal, launch: () => {} },
    { ...journal, deploymentGrant: {} }, { ...journal, emit: true }]) {
    await assert.rejects(probeLargeUsageFixture(local, inputs), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
})


test('larger serial schedule rejects remote and caller-selected controls before launch', async () => {
  const credentials = { username: 'synthetic-user', password: 'Synthetic-pass-A1' }
  const local = { ...config, ...credentials, origin: 'http://127.0.0.1:8080', target: 'http://127.0.0.1:8080/' }
  const journal = { workspaceJournal: 'never-created.jsonl' }
  for (const target of [{ ...config, ...credentials }, { ...local, target: config.target }]) {
    await assert.rejects(probeLargeUsageSchedule(target, journal), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
  for (const inputs of [null, {}, { ...journal, variablesPerEnvironment: 100 }, { ...journal, workers: 5 },
    { ...journal, plan: {} }, { ...journal, launch: () => {} }, { ...journal, measureLimitMs: 900000 },
    { ...journal, deploymentGrant: {} }, { ...journal, signal: {} }, { ...journal, emit: true }]) {
    await assert.rejects(probeLargeUsageSchedule(local, inputs), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
})

test('five-session cohort waits for all ready and verifies peers after first finalization', async () => {
  const trace = []
  const result = await runUsageSessionCohort(async (worker, join) => {
    trace.push('ready:' + worker)
    await join(async () => { trace.push('peer:' + worker) })
    trace.push('closed:' + worker)
    return { status: 'PASS' }
  })
  assert.equal(result.status, 'PASS')
  assert.deepEqual(trace.slice(0, 5), ['ready:1', 'ready:2', 'ready:3', 'ready:4', 'ready:5'])
  assert.equal(trace[5], 'closed:1')
  assert.equal(result.workers.filter(worker => worker.peerVerified).length, 4)
  assert.ok(result.workers.every(worker => worker.ready && worker.status === 'PASS'))
  for (let worker = 2; worker <= 5; worker += 1) {
    assert.ok(trace.indexOf('peer:' + worker) > trace.indexOf('closed:1'))
    assert.ok(trace.indexOf('closed:' + worker) > trace.indexOf('peer:' + worker))
  }
})

test('five-session cohort releases admitted peers on failure before readiness', { timeout: 2000 }, async () => {
  const started = []
  const closed = []
  const result = await runUsageSessionCohort(async (worker, join) => {
    started.push(worker)
    try {
      if (worker === 3) {
        throw new Error('private synthetic detail')
      }
      await join(async () => { assert.fail('peer verification must not run') })
      return { status: 'PASS' }
    } finally {
      closed.push(worker)
    }
  })
  assert.equal(result.status, 'FAIL')
  assert.deepEqual(started, [1, 2, 3])
  assert.deepEqual(closed.sort(), [1, 2, 3])
  assert.deepEqual(result.workers.map(worker => worker.status), ['FAIL', 'FAIL', 'FAIL', 'NOT_STARTED', 'NOT_STARTED'])
  assert.ok(!JSON.stringify(result).includes('private synthetic detail'))
})

test('five-session cohort fails and drains if the first session finalization fails', { timeout: 2000 }, async () => {
  const closed = []
  const result = await runUsageSessionCohort(async (worker, join) => {
    await join(async () => { assert.fail('failed first session cannot release peer verification') })
    closed.push(worker)
    return { status: worker === 1 ? 'FAIL' : 'PASS' }
  })
  assert.equal(result.status, 'FAIL')
  assert.deepEqual(closed.sort(), [1, 2, 3, 4, 5])
  assert.ok(result.workers.every(worker => worker.ready && !worker.peerVerified && worker.status === 'FAIL'))
})

test('five-session cohort rejects missing readiness and peer verification errors', { timeout: 2000 }, async () => {
  const missing = await runUsageSessionCohort(async () => ({ status: 'PASS' }))
  assert.equal(missing.status, 'FAIL')
  assert.equal(missing.workers[1].status, 'NOT_STARTED')
  const failed = await runUsageSessionCohort(async (worker, join) => {
    await join(async () => {
      if (worker === 3) {
        throw new Error('private synthetic detail')
      }
    })
    return { status: 'PASS' }
  })
  assert.equal(failed.status, 'FAIL')
  assert.equal(failed.workers[2].status, 'FAIL')
  assert.ok(!JSON.stringify(failed).includes('private synthetic detail'))
})

test('five-session preflight rejects invalid groups and caller-supplied launch before access', async () => {
  const origin = 'http://127.0.0.1:8080'
  const local = Array.from({ length: 5 }, (_, i) => ({ ...config, origin, target: origin + '/',
    username: 'synthetic-' + i, password: 'Synthetic-pass-A1' }))
  for (const invalid of [null, [], local.slice(1), [...local, local[0]], [...local.slice(0, 4), local[0]],
    local.map(item => ({ ...item, origin: config.origin, target: config.target })),
    local.map(item => ({ ...item, origin: 'invalid', target: 'invalid/' })),
    [...local.slice(0, 4), { ...local[4], target: config.target }]]) {
    await assert.rejects(probeUsageSessionCohort(invalid), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
  for (const inputs of [null, { launch: () => {} }, { workspaceJournal: 'never-created.jsonl' }, { emit: true }]) {
    await assert.rejects(probeUsageSessionCohort(local, inputs), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
})

function ownedCohortSnapshot(worker, claim) {
  const base = worker * 100
  const projects = Array.from({ length: 2 }, (_, i) => ({ id: base + i + 1 }))
  const environments = Array.from({ length: 4 }, (_, i) => ({ id: base + i + 1, folderId: projects[Math.floor(i / 2)].id }))
  const variables = Array.from({ length: 40 }, (_, i) => ({ id: base + i + 1, collectionId: environments[Math.floor(i / 10)].id }))
  for (const [kind, items] of Object.entries({ projects, environments, variables })) {
    for (const item of items) {
      claim(kind, item.id)
    }
  }
  return { projects, environments, variables }
}

test('owned cohort verifies all five fixtures before serial cleanup and finalization', { timeout: 2000 }, async () => {
  const trace = []
  const result = await runUsageOwnedCohort(async (worker, { claim, join }) => {
    const snapshot = ownedCohortSnapshot(worker, claim)
    trace.push('ready:' + worker)
    await join(snapshot, async () => { trace.push('verify:' + worker) },
      async () => { trace.push('cleanup:' + worker) })
    trace.push('closed:' + worker)
    return { status: 'PASS' }
  })
  assert.equal(result.status, 'PASS')
  assert.deepEqual(result.claimed, { projects: 10, environments: 20, variables: 200 })
  assert.ok(result.workers.every(worker => worker.ready && worker.verified && worker.cleaned && worker.status === 'PASS'))
  assert.deepEqual(trace.slice(0, 5), ['ready:1', 'ready:2', 'ready:3', 'ready:4', 'ready:5'])
  assert.deepEqual(trace.slice(5, 10).sort(), ['verify:1', 'verify:2', 'verify:3', 'verify:4', 'verify:5'])
  assert.deepEqual(trace.slice(10), ['cleanup:1', 'closed:1', 'cleanup:2', 'closed:2',
    'cleanup:3', 'closed:3', 'cleanup:4', 'closed:4', 'cleanup:5', 'closed:5'])
})

test('owned cohort refuses same-type duplicate before accepting a second fixture', { timeout: 2000 }, async () => {
  const started = []
  const closed = []
  const result = await runUsageOwnedCohort(async (worker, { claim, join }) => {
    started.push(worker)
    try {
      const snapshot = ownedCohortSnapshot(1, claim)
      await join(snapshot, async () => { assert.fail('unsafe verify') }, async () => { assert.fail('unsafe cleanup') })
      return { status: 'PASS' }
    } finally {
      closed.push(worker)
    }
  })
  assert.equal(result.status, 'FAIL')
  assert.deepEqual(started, [1, 2])
  assert.deepEqual(closed.sort(), [1, 2])
  assert.equal(result.claimed.projects, 2)
  assert.ok(result.workers.every(worker => !worker.cleaned))
})

test('owned cohort rejects incomplete, foreign-parent and invalid identity claims before cleanup', { timeout: 2000 }, async () => {
  for (const defect of ['missing', 'foreign', 'invalid', 'token', 'missing-ready']) {
    const result = await runUsageOwnedCohort(async (worker, { claim, join }) => {
      const snapshot = ownedCohortSnapshot(worker, claim)
      if (defect === 'missing') {
        snapshot.variables.pop()
      }
      if (defect === 'foreign') {
        snapshot.environments[0].folderId = 999
      }
      if (defect === 'invalid') {
        claim('variables', -1)
      }
      if (defect === 'token') {
        claim('tokens', 1)
      }
      if (defect !== 'missing-ready') {
        await join(snapshot, async () => { assert.fail('unsafe verify') }, async () => { assert.fail('unsafe cleanup') })
      }
      return { status: 'PASS' }
    })
    assert.equal(result.status, 'FAIL')
    assert.equal(result.workers[1].status, 'NOT_STARTED')
    assert.ok(result.workers.every(worker => !worker.cleaned))
  }
})

test('owned cohort drains failed coexistence verification without any cleanup', { timeout: 2000 }, async () => {
  const closed = []
  const cleaned = []
  const result = await runUsageOwnedCohort(async (worker, { claim, join }) => {
    try {
      await join(ownedCohortSnapshot(worker, claim), async () => {
        if (worker === 3) {
          throw new Error('private synthetic detail')
        }
      }, async () => { cleaned.push(worker) })
      return { status: 'PASS' }
    } finally {
      closed.push(worker)
    }
  })
  assert.equal(result.status, 'FAIL')
  assert.deepEqual(cleaned, [])
  assert.deepEqual(closed.sort(), [1, 2, 3, 4, 5])
  assert.ok(!JSON.stringify(result).includes('private synthetic detail'))
})

test('owned cohort stops later cleanups after ambiguous cleanup or finalization', { timeout: 2000 }, async () => {
  for (const fault of ['cleanup', 'finalize']) {
    const cleaned = []
    const result = await runUsageOwnedCohort(async (worker, { claim, join }) => {
      await join(ownedCohortSnapshot(worker, claim), async () => {}, async () => {
        cleaned.push(worker)
        if (worker === 2 && fault === 'cleanup') {
          throw new Error('private synthetic detail')
        }
      })
      return { status: worker === 2 && fault === 'finalize' ? 'FAIL' : 'PASS' }
    })
    assert.equal(result.status, 'FAIL')
    assert.deepEqual(cleaned, [1, 2])
    assert.equal(result.workers[0].status, 'PASS')
    assert.ok(result.workers.slice(2).every(worker => !worker.cleaned))
  }
})

test('owned cohort rejects remote, duplicate journals and unapproved controls before launch', async () => {
  const origin = 'http://127.0.0.1:8080'
  const local = Array.from({ length: 5 }, (_, i) => ({ ...config, origin, target: origin + '/',
    username: 'synthetic-' + i, password: 'Synthetic-pass-A1' }))
  const journals = Array.from({ length: 5 }, (_, i) => 'not-created-' + i + '.jsonl')
  for (const invalid of [null, {}, { journals: journals.slice(1) }, { journals: [...journals.slice(0, 4), './' + journals[0]] },
    { journals, emit: true }, { journals, launch: () => {} }, { journals, variablesPerEnvironment: 100 },
    { journals: new Array(5) }]) {
    await assert.rejects(probeUsageOwnedCohort(local, invalid), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
  await assert.rejects(probeUsageOwnedCohort(local.map(item => ({ ...item, origin: config.origin, target: config.target })),
    { journals }), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
})

test('measured cohort rejects remote, duplicate journals and unapproved controls before launch', async () => {
  const origin = 'http://127.0.0.1:8080'
  const local = Array.from({ length: 5 }, (_, i) => ({ ...config, origin, target: origin + '/',
    username: 'synthetic-' + i, password: 'Synthetic-pass-A1' }))
  const journals = Array.from({ length: 5 }, (_, i) => 'not-created-' + i + '.jsonl')
  for (const invalid of [null, {}, { journals: journals.slice(1) }, { journals: [...journals.slice(0, 4), './' + journals[0]] },
    { journals, emit: true }, { journals, launch: () => {} }, { journals, variablesPerEnvironment: 100 }, { journals, plan: {} }, { journals, deploymentGrant: {} },
    { journals: new Array(5) }]) {
    await assert.rejects(probeUsageMeasuredCohort(local, invalid), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
  await assert.rejects(probeUsageMeasuredCohort(local.map(item => ({ ...item, origin: config.origin, target: config.target })),
    { journals }), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
})

test('large measured cohort rejects remote, duplicate journals and unapproved controls before launch', async () => {
  const origin = 'http://127.0.0.1:8080'
  const local = Array.from({ length: 5 }, (_, i) => ({ ...config, origin, target: origin + '/',
    username: 'synthetic-' + i, password: 'Synthetic-pass-A1' }))
  const journals = Array.from({ length: 5 }, (_, i) => 'not-created-' + i + '.jsonl')
  for (const invalid of [null, {}, { journals: journals.slice(1) }, { journals: [...journals.slice(0, 4), './' + journals[0]] },
    { journals, emit: true }, { journals, launch: () => {} }, { journals, variablesPerEnvironment: 100 }, { journals, plan: {} }, { journals, deploymentGrant: {} },
    { journals: new Array(5) }]) {
    await assert.rejects(probeLargeUsageMeasuredCohort(local, invalid), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
  await assert.rejects(probeLargeUsageMeasuredCohort(local.map(item => ({ ...item, origin: config.origin, target: config.target })),
    { journals }), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
})

test('U01 fixture cohort rejects remote, mismatched origin, caller controls and duplicate workers before launch', async () => {
  const origin = 'http://127.0.0.1:8080'
  const local = Array.from({ length: 5 }, (_, i) => ({ ...config, origin, target: origin + '/',
    username: 'synthetic-' + i, password: 'Synthetic-pass-A1' }))
  const journals = local.map((_, i) => 'not-created-u01-' + i + '.jsonl')
  const input = { version: 1, profile: 'U01-C', blocksPerWorker: 3, seed: 42, paceMs: 2000,
    warmupMs: 1000, cooldownMs: 1000, targetMeasureMs: 600000, measureLimitMs: 900000,
    target: { scope: 'isolated-disposable', originSha256: createHash('sha256').update(origin).digest('hex'),
      imageDigest: 'sha256:' + 'a'.repeat(64), revision: 'b'.repeat(40), volumeSha256: 'c'.repeat(64) },
    monitor: { originSha256: 'd'.repeat(64), labelsSha256: 'e'.repeat(64) } }
  for (const invalid of [null, {}, { journals: journals.slice(1) }, { journals: new Array(5) },
    { journals: [...journals.slice(0, 4), './' + journals[0]] }, { journals, emit: true },
    { journals, launch: () => {} }, { journals, deploymentGrant: {} }, { journals, clock: {} }]) {
    await assert.rejects(probeU01FixtureCohort(local, input, invalid), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
  for (const configs of [local.slice(1), [...local.slice(0, 4), local[0]],
    local.map(item => ({ ...item, origin: config.origin, target: config.target })),
    local.map(item => ({ ...item, origin: 'http://127.0.0.1:8081', target: 'http://127.0.0.1:8081/' }))]) {
    await assert.rejects(probeU01FixtureCohort(configs, input, { journals }), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  }
  await assert.rejects(probeU01FixtureCohort(local, { ...input, profile: 'U01-A' }, { journals }),
    { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  await assert.rejects(probeU01FixtureCohort(local, { ...input, measureLimitMs: 360000 }, { journals }),
    { code: 'INVALID_U01_MANIFEST' })
})
