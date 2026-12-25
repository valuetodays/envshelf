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

// Read-only snapshot used only by the fixed usage fixture reveal/hide path.
// Every check still runs before reveal and after hide, but in one browser
// round trip instead of a chain of selection, row and mask reads.
export function hasExpectedMaskedSelection({ projectId, projectName, environmentId, environmentName, id, key }) {
  function normalized(text) {
    return text.replace(/\s+/g, ' ').trim()
  }
  function visible(node) {
    if (!node || node.closest('[aria-hidden="true"], [inert]') || getComputedStyle(node).visibility !== 'visible') {
      return false
    }
    const rect = node.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }
  const roots = document.querySelectorAll('.workspace')
  if (roots.length !== 1 || !visible(roots[0])) {
    return false
  }
  const root = roots[0]
  function selectedButton(selector, name) {
    const buttons = [...root.querySelectorAll(selector)]
    const matching = buttons.filter(node => [...node.querySelectorAll('span')].some(span => normalized(span.textContent) === name))
    const current = buttons.filter(node => node.getAttribute('aria-current') === 'true')
    return matching.length === 1 && current.length === 1 && matching[0] === current[0] &&
      visible(matching[0]) && [...matching[0].querySelectorAll('span')].some(span => normalized(span.textContent) === name && visible(span))
  }
  const headings = [...root.querySelectorAll('.project-header h2')].filter(node => normalized(node.textContent) === projectName)
  if (!selectedButton('aside .branch', projectName) || !selectedButton('.environment-tab', environmentName) ||
      headings.length !== 1 || !visible(headings[0]) || headings[0].hasAttribute('aria-label') ||
      headings[0].hasAttribute('aria-labelledby') || ![null, 'heading'].includes(headings[0].getAttribute('role'))) {
    return false
  }
  try {
    const storageKeys = Object.keys(sessionStorage).filter(name => name.startsWith('envshelf.selection.'))
    const ids = storageKeys.length === 1 ? JSON.parse(sessionStorage.getItem(storageKeys[0])) : null
    if (!Array.isArray(ids) || ids.length !== 2 || ids[0] !== projectId || ids[1] !== environmentId) {
      return false
    }
  } catch {
    return false
  }
  // The pinned Trial and current workspace both use one native, explicitly
  // labelled checkbox per data row. Reject alternate label/role mechanisms
  // rather than silently selecting a different accessible row.
  const boxes = [...root.querySelectorAll('tbody tr input[type="checkbox"], tbody tr [role="checkbox"]')]
  if (boxes.some(box => !box.matches('input[type="checkbox"]') || !box.hasAttribute('aria-label') ||
      box.hasAttribute('aria-labelledby') || ![null, 'checkbox'].includes(box.getAttribute('role')))) {
    return false
  }
  const matches = boxes.filter(box => normalized(box.getAttribute('aria-label')) === key)
  if (matches.length !== 1 || matches[0].value !== String(id) || !visible(matches[0])) {
    return false
  }
  const row = matches[0].closest('tr')
  const masks = row.querySelectorAll('td:nth-child(3) code')
  return visible(row) && masks.length === 1 && visible(masks[0]) && normalized(masks[0].textContent) === '••••••••'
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
