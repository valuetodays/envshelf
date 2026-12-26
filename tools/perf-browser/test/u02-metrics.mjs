import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export const U02_COUNT = 'envshelf_http_request_duration_seconds_count'
export const U02_IN_FLIGHT = 'envshelf_http_requests_in_flight'

// The server decrements in-flight before committing its histogram count.
// Require two idle observations of the same exact count. When the expected
// count is known, never accept an overshoot or a lower stable count.
export async function settleU02Metrics(scrape, expected = null, { pause = () => delay(25), attempts = 40 } = {}) {
  assert.ok(expected === null || (Number.isSafeInteger(expected) && expected >= 0))
  let previous = null
  let idle = null
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const snapshot = await scrape()
    const count = snapshot[U02_COUNT]
    const active = snapshot[U02_IN_FLIGHT]
    assert.ok(Number.isSafeInteger(count) && count >= 0 && Number.isSafeInteger(active) && active >= 0,
      'missing or invalid U02 HTTP metrics')
    assert.ok(previous === null || count >= previous, 'U02 HTTP counter regressed')
    assert.ok(expected === null || count <= expected, 'unexpected extra U02 HTTP request')
    if (active === 0 && (expected === null || count === expected)) {
      if (idle === count) {
        return snapshot
      }
      idle = count
    } else {
      idle = null
    }
    previous = count
    if (attempt + 1 < attempts) {
      await pause()
    }
  }
  assert.fail('U02 HTTP metrics did not settle at the required count')
}
