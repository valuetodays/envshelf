import assert from 'node:assert/strict'
import { test } from 'node:test'
import { settleU02Metrics, U02_COUNT, U02_IN_FLIGHT } from './u02-metrics.mjs'

const sample = (count, active = 0) => ({ [U02_COUNT]: count, [U02_IN_FLIGHT]: active })
const options = { pause: async () => {}, attempts: 6 }
const source = rows => async () => {
  assert.ok(rows.length > 0, 'unexpected scrape')
  return rows.shift()
}

test('U02 baseline waits for idle and stable count', async () => {
  const rows = [sample(10, 1), sample(10), sample(11), sample(11)]
  assert.deepEqual(await settleU02Metrics(source(rows), null, options), sample(11))
  assert.equal(rows.length, 0)
})

test('U02 exact target waits for delayed count even when in-flight is zero', async () => {
  const rows = [sample(54), sample(54), sample(55, 1), sample(55), sample(55)]
  assert.deepEqual(await settleU02Metrics(source(rows), 55, options), sample(55))
  assert.equal(rows.length, 0)
})

test('U02 never accepts extra, missing, regressed or unsettled counts', async () => {
  await assert.rejects(settleU02Metrics(source([sample(56)]), 55, options), /unexpected extra/)
  await assert.rejects(settleU02Metrics(source([sample(null)]), 55, options), /missing or invalid/)
  await assert.rejects(settleU02Metrics(source([sample(54), sample(53)]), 55, options), /regressed/)
  await assert.rejects(settleU02Metrics(async () => sample(54), 55, options), /did not settle/)
  await assert.rejects(settleU02Metrics(async () => sample(55, 1), 55, options), /did not settle/)
})
