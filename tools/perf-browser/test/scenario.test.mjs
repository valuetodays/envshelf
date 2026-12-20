import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scenarioPlan, actionPacer, executeScenario } from '../src/scenario.mjs'
import { parseConfig } from '../src/config.mjs'
import { probe } from '../src/probe.mjs'

const options = { seed: 42, paceMs: 10, counts: { variables: 2, transfer: 1, comparison: 1, token_activity: 1 } }
const expected = ['transfer', 'comparison', 'token_activity', 'variables', 'variables']

test('default cumulative scenario preserves original order; seeded composition is reproducible', () => {
  assert.deepEqual(scenarioPlan(), { seed: null, paceMs: 0, stages: ['variables', 'transfer', 'comparison', 'token_activity'] })
  const plan = scenarioPlan(options)
  assert.deepEqual(plan, { seed: 42, paceMs: 10, stages: expected })
  assert.deepEqual(scenarioPlan(options), plan)
  assert.notDeepEqual(scenarioPlan({ ...options, seed: 43 }).stages, expected)
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.stages))
  assert.deepEqual(scenarioPlan({ seed: 0, paceMs: 1000, counts: {
    variables: 0, transfer: 0, comparison: 0, token_activity: 1,
  } }).stages, ['token_activity'])
})

test('reject unknown or unbounded scenario inputs before any browser launch', async () => {
  for (const input of [null, {}, { ...options, secret: 'private' }, { ...options, seed: -1 },
    { ...options, seed: 0x100000000 }, { ...options, seed: '42' },
    { ...options, paceMs: -1 }, { ...options, paceMs: 1001 },
    { ...options, counts: { ...options.counts, variables: 3 } },
    { ...options, counts: { variables: 2, transfer: 2, comparison: 2, token_activity: 2 } },
    { ...options, counts: { variables: 0, transfer: 0, comparison: 0, token_activity: 0 } },
    { ...options, counts: { ...options.counts, unknown: 1 } },
    { ...options, counts: { ...options.counts, variables: 1.5 } },
    { ...options, counts: { variables: 1 } }]) {
    assert.throws(() => scenarioPlan(input), { code: 'INVALID_SCENARIO' })
  }
  let launches = 0
  const launch = async () => { launches += 1 }
  const config = parseConfig(['--target', 'https://test.example.com'])
  await assert.rejects(probe(config, { scenario: options, launch }), { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  await assert.rejects(probe(config, { scenario: options, session: true, workspaceJournal: 'fixture.jsonl', launch }),
    { code: 'WORKSPACE_FIXTURE_REQUIRED' })
  const local = parseConfig(['--target', 'http://127.0.0.1:8080'])
  await assert.rejects(probe(local, { scenario: { ...options, paceMs: 1001 }, session: true, workspaceJournal: 'fixture.jsonl', launch }),
    { code: 'INVALID_SCENARIO' })
  assert.equal(launches, 0)
})

test('scenario executes only planned stages serially, stops on first failure', async () => {
  const events = []
  const executed = []
  const handlers = Object.fromEntries(expected.map(stage => [stage, async step => { executed.push(step.stage) }]))
  await executeScenario(scenarioPlan(options), handlers, event => events.push(event))
  assert.deepEqual(executed, expected)
  assert.deepEqual(events, expected.flatMap((stage, index) => [
    { event: 'STAGE_START', stage, stageIndex: index + 1 },
    { event: 'STAGE_COMPLETE', stage, stageIndex: index + 1 },
  ]))
  executed.length = 0
  events.length = 0
  handlers.comparison = async () => { throw new Error('fixture failed') }
  await assert.rejects(executeScenario(scenarioPlan(options), handlers, event => events.push(event)), /fixture failed/)
  assert.deepEqual(executed, ['transfer'])
  assert.deepEqual(events.map(event => [event.event, event.stage]), [
    ['STAGE_START', 'transfer'], ['STAGE_COMPLETE', 'transfer'], ['STAGE_START', 'comparison'],
  ])
})

test('action pacer waits only between successive actions and zero means no delay', async () => {
  const waits = []
  const pace = actionPacer(10, async ms => { waits.push(ms) })
  await pace()
  assert.deepEqual(waits, [])
  await pace()
  await pace()
  assert.deepEqual(waits, [10, 10])
  const immediate = actionPacer(0, async ms => { waits.push(ms) })
  await immediate()
  await immediate()
  assert.deepEqual(waits, [10, 10])
})
