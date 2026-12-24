import { classifyRequest } from './network.mjs'

// Executed in the browser with only expected synthetic keys/IDs. Assert the
// entire rendered table in one read-only snapshot; never return cell values.
export function hasExpectedMaskedRows(items) {
  const rows = [...document.querySelectorAll('.workspace tbody tr')]
  if (!items.length || rows.length !== items.length) {
    return false
  }
  const expected = new Map(items.map(item => [item.key, String(item.id)]))
  if (expected.size !== items.length || new Set(expected.values()).size !== items.length) {
    return false
  }
  function visible(node) {
    if (!node || node.closest('[aria-hidden="true"]') || getComputedStyle(node).visibility !== 'visible') {
      return false
    }
    const rect = node.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }
  for (const row of rows) {
    const boxes = row.querySelectorAll('input[type="checkbox"]')
    const masks = row.querySelectorAll('td:nth-child(3) code')
    if (!visible(row) || boxes.length !== 1 || masks.length !== 1 || !visible(boxes[0]) || !visible(masks[0]) ||
        masks[0].textContent.trim() !== '••••••••' || boxes[0].hasAttribute('aria-labelledby') ||
        ![null, 'checkbox'].includes(boxes[0].getAttribute('role'))) {
      return false
    }
    const key = boxes[0].getAttribute('aria-label')
    if (!expected.has(key) || boxes[0].value !== expected.get(key)) {
      return false
    }
    expected.delete(key)
  }
  return expected.size === 0
}

// Count observed same-origin business requests without preserving paths,
// bodies, query strings or any plaintext. Count only within the operation.
export async function withUsageRequests(page, origin, expected, task, check) {
  let count = 0
  let wrong = false
  const observe = request => {
    const kind = classifyRequest(request.url(), request.method(), origin)
    if (kind) {
      count = Math.min(count + 1, 2)
      if (!expected || kind.group !== 'variables' || kind.method !== 'POST') {
        wrong = true
      }
    }
  }
  page.on('request', observe)
  try {
    await task()
    check(!wrong && count === expected, 'USAGE_REQUEST_COUNT_MISMATCH')
  } finally {
    page.off('request', observe)
  }
}

// Reusable operations on already prepared owned data. These callbacks are
// not a workload entry point; the bounded fixture exercises them in CI.
export function usageCommonActions(page, config, { selected, masked, verifyRows, check, safe, mutate }) {
  const root = page.locator('.workspace')
  const opts = { timeout: config.timeoutMs }
  const visible = { ...opts, state: 'visible' }
  const searchBox = root.getByRole('searchbox', { name: 'Search keys', exact: true })
  const button = (name, scope) => scope.getByRole('button', { name, exact: true })

  async function browse(parent, env, entries) {
    await verifyRows(parent, env, entries)
  }

  async function search(parent, env, entries) {
    await verifyRows(parent, env, entries)
    const { item } = entries[0]
    await withUsageRequests(page, config.origin, 0, async () => {
      check(await searchBox.inputValue(opts) === '')
      await searchBox.fill(item.key.toLowerCase(), opts)
      await masked(parent, env, item)
      check(await root.locator('tbody tr').count() === 1, 'USAGE_SEARCH_MISMATCH')
      await searchBox.fill('PERF_USAGE_NO_MATCH', opts)
      await root.getByText('No matching keys.', { exact: true }).waitFor(visible)
      check(await root.locator('tbody tr').count() === 0, 'USAGE_SEARCH_MISMATCH')
      await searchBox.fill('', opts)
      await verifyRows(parent, env, entries)
      await selected(parent, env)
      safe()
    }, check)
  }

  async function copy(parent, env, entry, kind) {
    const { item, value } = entry
    check(kind === 'key' || kind === 'value')
    const r = await masked(parent, env, item)
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: config.origin })
    try {
      safe()
      await page.evaluate(() => navigator.clipboard.writeText(''))
      await withUsageRequests(page, config.origin, kind === 'key' ? 0 : 1, async () => {
        if (kind === 'key') {
          await button('Copy key', r).click(opts)
        } else {
          await mutate('POST', 'variables/' + item.id + '/reveal', { purpose: 'copy' },
            () => button('Copy value', r).click(opts), data => {
              check(data?.id === item.id && data.value === value, 'VARIABLE_VALUE_MISMATCH')
              return item
            }, { save: false })
        }
        await root.getByText('Copied.', { exact: true }).waitFor(visible)
        check(await page.evaluate(async expected => (await navigator.clipboard.readText()) === expected,
          kind === 'key' ? item.key : value), 'CLIPBOARD_MISMATCH')
        await masked(parent, env, item)
        safe()
      }, check)
    } finally {
      // Never read or retain pre-existing clipboard content. Clear the
      // isolated fixture clipboard even when validation fails.
      check(new URL(page.url()).origin === config.origin, 'TARGET_MISMATCH')
      await page.evaluate(() => navigator.clipboard.writeText(''))
      check(await page.evaluate(async () => (await navigator.clipboard.readText()) === ''), 'CLIPBOARD_CLEANUP_FAILED')
    }
  }

  return { browse, search, copy }
}
