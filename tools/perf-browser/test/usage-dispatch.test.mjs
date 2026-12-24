import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileUsagePlan } from '../src/usage-plan.mjs'
import { usageDispatcher, usageTaskRoute } from '../src/usage-dispatch.mjs'

const input = { version: 1, workers: 1, variablesPerEnvironment: 10, blocksPerWorker: 1,
  seed: 42, paceMs: 250, warmupMs: 0, cooldownMs: 0 }
const names = ['browse', 'search', 'revealHide', 'copyKey', 'copyValue', 'download', 'copyAll', 'compare', 'write', 'importAdditive']

test('all compiled tasks dispatch to exactly one known logical handler in serial and parallel plans', async () => {
  for (const workers of [1, 5]) {
    const plan = compileUsagePlan({ ...input, workers })
    for (const { worker, actions } of plan.workers) {
      const calls = []
      const handlers = Object.fromEntries(names.map(name => [name, async task => { calls.push([name, task.index]) }]))
      const dispatch = usageDispatcher({ worker, clipboard: plan.clipboard }, handlers)
      for (const action of actions) {
        const task = { worker, ...action }
        const result = await dispatch(task)
        assert.deepEqual(result, { status: 'PASS', route: usageTaskRoute(task, { worker, clipboard: plan.clipboard }) })
      }
      assert.equal(calls.length, 100)
      assert.deepEqual(calls.map(call => call[1]), actions.map(task => task.index))
      const seen = new Set(calls.map(call => call[0]))
      const expected = workers === 1 ? names : names.filter(name => !['copyKey', 'copyValue', 'copyAll'].includes(name))
      assert.deepEqual([...seen].sort(), expected.sort())
    }
  }
})

test('router rejects malformed, mismatched, prototype and parallel clipboard tasks before handlers', () => {
  const task = { worker: 1, index: 1, block: 1, family: 'individual', variant: 'copy_value' }
  const opts = { worker: 1, clipboard: 'serial' }
  for (const invalid of [{ ...task, family: 'browse' }, { ...task, variant: 'toString' },
    { ...task, family: '__proto__' }, { ...task, worker: 2 }, { ...task, block: 2 },
    { ...task, index: 301 }, { ...task, target: 'unexpected' }]) {
    assert.throws(() => usageTaskRoute(invalid, opts), { code: 'INVALID_USAGE_TASK' })
  }
  assert.throws(() => usageTaskRoute(task, { worker: 1, clipboard: 'disabled' }), { code: 'USAGE_CLIPBOARD_UNSUPPORTED' })
})

test('dispatch waits for verified completion, rejects overlap and stops after failure', async () => {
  const task = { worker: 1, index: 1, block: 1, family: 'browse', variant: 'browse' }
  let finish
  const gate = new Promise(resolve => { finish = resolve })
  let calls = 0
  const dispatch = usageDispatcher({ worker: 1, clipboard: 'serial' }, {
    browse: async () => { calls += 1; await gate; throw new Error('fixture failed') },
  })
  const pending = dispatch(task)
  await assert.rejects(dispatch(task), { code: 'USAGE_DISPATCH_STOPPED' })
  finish()
  await assert.rejects(pending, /fixture failed/)
  await assert.rejects(dispatch(task), { code: 'USAGE_DISPATCH_STOPPED' })
  assert.equal(calls, 1)
})
