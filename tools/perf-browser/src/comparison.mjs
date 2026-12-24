import { isDeepStrictEqual } from 'node:util'

const leftValues = { PERF_COMPARE_DIFF: 'compare-left-synthetic', PERF_COMPARE_EMPTY: '',
  PERF_COMPARE_LEFT: 'compare-left-only-synthetic', PERF_COMPARE_SAME: 'compare-equal-synthetic' }
const rightValues = { PERF_COMPARE_DIFF: 'compare-right-synthetic', PERF_COMPARE_EMPTY: '',
  PERF_COMPARE_RIGHT: 'compare-right-only-synthetic', PERF_COMPARE_SAME: 'compare-equal-synthetic' }

export function expectedComparison(left, right) {
  const keys = [...new Set([...left.keys(), ...right.keys()])].sort()
  return keys.map(key => {
    const a = left.get(key)
    const b = right.get(key)
    return { key, ids: [a?.item.id ?? 0, b?.item.id ?? 0], missing: !a || !b,
      different: Boolean(a && b && a.value !== b.value) }
  })
}

// Read-only, atomic assertion of the rendered comparison table. Values
// never leave this predicate, including in the failure case.
export function hasExpectedComparisonRows({ rows: expectedRows, names }) {
  const rows = [...document.querySelectorAll('.workspace .comparison tbody tr')]
  const expected = new Map(expectedRows.map(row => [row.key, row]))
  if (rows.length !== expectedRows.length || expected.size !== expectedRows.length) {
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
    const cells = row.querySelectorAll('td')
    if (!visible(row) || cells.length !== 4) {
      return false
    }
    const keys = cells[0].querySelectorAll('code')
    const key = keys.length === 1 ? keys[0].textContent.trim() : null
    const spec = expected.get(key)
    if (!spec || !visible(keys[0]) || cells[3].textContent.trim() !==
        (spec.missing ? 'Missing' : spec.different ? 'Value differs' : 'Same')) {
      return false
    }
    for (const [i, id] of spec.ids.entries()) {
      const cell = cells[i + 1]
      const buttons = [...cell.querySelectorAll('button,[role="button"]')]
      if (id) {
        const masks = cell.querySelectorAll('code')
        const label = 'Reveal ' + key + ' in ' + names[i]
        const reveal = buttons.filter(button => button.getAttribute('aria-label') === label)
        if (masks.length !== 1 || !visible(masks[0]) || masks[0].textContent.trim() !== '••••••••' ||
            reveal.length !== 1 || !visible(reveal[0]) || reveal[0].hasAttribute('aria-labelledby') ||
            ![null, 'button'].includes(reveal[0].getAttribute('role'))) {
          return false
        }
      } else {
        const missing = cell.querySelectorAll('.missing-value')
        if (missing.length !== 1 || !visible(missing[0]) || missing[0].textContent.trim() !== 'Missing' ||
            cell.textContent.trim() !== 'Missing' || buttons.length !== 0) {
          return false
        }
      }
    }
    expected.delete(key)
  }
  return expected.size === 0
}

export function comparisonActions(page, config, parent, left, right, records, { ownership, selected, mutate, check, safe, batchRows = false }) {
  const root = page.locator('.workspace')
  const compare = root.locator('.comparison')
  const button = (name, scope = root) => scope.getByRole('button', { name, exact: true })
  const opts = { timeout: config.timeoutMs }
  const visible = { ...opts, state: 'visible' }
  const sides = [left, right]
  const comparisonRow = key => compare.locator('tbody tr').filter({ has: page.getByText(key, { exact: true }) })
  const diffOnly = compare.getByRole('checkbox', { name: 'Diff only' })
  const search = compare.getByRole('searchbox', { name: 'Search keys' })
  const expected = expectedComparison(...records)

  async function context() {
    for (const [i, env] of sides.entries()) {
      ownership.environment(env, parent)
      for (const { item } of records[i].values()) {
        ownership.variable(item, parent, env)
      }
    }
    check(await button('Compare').getAttribute('aria-current', opts) === 'true')
    await root.locator('.project-header').getByRole('heading', { name: parent.name, exact: true }).waitFor(visible)
    check(await compare.getByLabel('Left environment').inputValue(opts) === String(left.id))
    check(await compare.getByLabel('Right environment').inputValue(opts) === String(right.id))
    safe()
  }

  async function assertRows(rows) {
    await context()
    check(isDeepStrictEqual(await compare.locator('thead th').allTextContents(), ['Key', left.name, right.name, 'Difference']))
    if (batchRows) {
      const handle = await page.waitForFunction(hasExpectedComparisonRows, { rows, names: sides.map(side => side.name) }, opts)
      await handle.dispose()
      await context()
      return
    }
    check(await compare.locator('tbody tr').count() === rows.length)
    for (const expected of rows) {
      const r = comparisonRow(expected.key)
      await r.waitFor(visible)
      check(await r.count() === 1)
      const cells = r.locator('td')
      check(await cells.count() === 4)
      check(await cells.nth(3).textContent(opts).then(x => x.trim()) ===
        (expected.missing ? 'Missing' : expected.different ? 'Value differs' : 'Same'), 'COMPARISON_STATUS_MISMATCH')
      for (const [i, id] of expected.ids.entries()) {
        const cell = cells.nth(i + 1)
        if (id) {
          await cell.locator('code').filter({ hasText: /^••••••••$/ }).waitFor(visible)
          check(await button('Reveal ' + expected.key + ' in ' + sides[i].name, cell).count() === 1)
        } else {
          check(await cell.getByText('Missing', { exact: true }).count() === 1)
          check(await cell.getByRole('button').count() === 0)
        }
      }
    }
  }

  async function refresh(label) {
    await mutate('POST', 'folders/' + parent.id + '/compare', { ids: [left.id, right.id] },
      () => button(label).click(opts), data => {
        check(isDeepStrictEqual(data, expected), 'COMPARISON_RESPONSE_MISMATCH')
        return { id: parent.id, environments: [left.id, right.id], keys: expected.map(r => r.key) }
      }, { save: false })
    await compare.locator('tbody tr').first().waitFor(visible)
    await assertRows(expected)
  }

  async function enter() {
    await selected(parent, left)
    for (const [i, env] of sides.entries()) {
      ownership.environment(env, parent)
      for (const { item } of records[i].values()) {
        ownership.variable(item, parent, env)
      }
    }
    await refresh('Compare')
  }

  async function filter(key) {
    await context()
    check(expected.some(r => r.key === key && (r.missing || r.different)), 'COMPARISON_STATUS_MISMATCH')
    await diffOnly.check(opts)
    await assertRows(expected.filter(r => r.missing || r.different))
    await search.fill(key.toLowerCase(), opts)
    await assertRows(expected.filter(r => r.key === key))
    await search.fill('PERF_COMPARE_NO_MATCH', opts)
    await compare.getByText('No matching keys.', { exact: true }).waitFor(visible)
    check(await compare.locator('tbody tr').count() === 0)
    await search.fill('', opts)
    await diffOnly.uncheck(opts)
    await assertRows(expected)
  }

  return { expected, context, assertRows, enter, filter, refresh }
}

export async function runComparison(page, config, parent, left, right, { ownership, selected, action, mutate, check, safe, switchEnvironment }) {
  const root = page.locator('.workspace')
  const compare = root.locator('.comparison')
  const dialog = root.getByRole('dialog')
  const button = (name, scope = root) => scope.getByRole('button', { name, exact: true })
  const opts = { timeout: config.timeoutMs }
  const visible = { ...opts, state: 'visible' }
  const sides = [left, right]
  const records = [new Map(), new Map()]
  const row = key => root.locator('tbody tr').filter({ has: page.getByRole('checkbox', { name: key, exact: true }) })
  const comparisonRow = key => compare.locator('tbody tr').filter({ has: page.getByText(key, { exact: true }) })

  async function ownedRow(env, item) {
    ownership.variable(item, parent, env)
    await selected(parent, env)
    const r = row(item.key)
    await r.waitFor(visible)
    check(await r.count() === 1 && await r.getByRole('checkbox', { name: item.key, exact: true }).inputValue(opts) === String(item.id))
    await r.locator('td:nth-child(3) code').filter({ hasText: /^••••••••$/ }).waitFor(visible)
    return r
  }

  async function create(env, key, value) {
    let item
    await action('create_compare_entry', async () => {
      await selected(parent, env)
      check(await row(key).count() === 0)
      await button('Add variable').click(opts)
      await dialog.getByRole('heading', { name: 'Add variable', exact: true }).waitFor(visible)
      await dialog.locator('input').fill(key, opts)
      await dialog.locator('textarea').nth(0).fill(value, opts)
      await dialog.locator('textarea').nth(1).fill('', opts)
      item = await mutate('POST', 'collections/' + env.id + '/variables', { key, value, remark: '' }, 'Save',
        data => ownership.addVariable(data, parent, env, key, ''))
      await ownedRow(env, item)
    })
    return { item, value }
  }

  for (const [i, env] of sides.entries()) {
    await switchEnvironment(parent, env)
    ownership.emptyEnvironment(env, parent)
    await root.getByText('No variables yet.', { exact: true }).waitFor(visible)
    for (const [key, value] of Object.entries(i === 0 ? leftValues : rightValues)) {
      records[i].set(key, await create(env, key, value))
    }
  }
  await switchEnvironment(parent, left)
  const { expected, context, assertRows, enter, filter, refresh } = comparisonActions(page, config, parent, left, right, records,
    { ownership, selected, mutate, check, safe })
  await action('compare_environments', enter)
  await action('filter_comparison', () => filter('PERF_COMPARE_DIFF'))

  await action('refresh_comparison', async () => {
    await context()
    await refresh('Refresh comparison')
  })

  for (const key of ['PERF_COMPARE_EMPTY', 'PERF_COMPARE_DIFF']) {
    await action('reveal_comparison', async () => {
      await context()
      const { item, value } = records[0].get(key)
      const cell = comparisonRow(key).locator('td').nth(1)
      await mutate('POST', 'variables/' + item.id + '/reveal', { purpose: 'reveal' },
        () => button('Reveal ' + key + ' in ' + left.name, cell).click(opts), data => {
          check(data?.id === item.id && data.value === value, 'COMPARISON_VALUE_MISMATCH')
          return item
        }, { save: false })
      await button('Hide ' + key + ' in ' + left.name, cell).waitFor(visible)
      check(await cell.locator('code').textContent(opts) === (value || '(empty)'), 'COMPARISON_VALUE_MISMATCH')
    })
  }

  await action('hide_comparison', async () => {
    await context()
    await button('Hide all', compare).click(opts)
    await assertRows(expected)
    check(!(await compare.textContent(opts)).includes('compare-left-synthetic'), 'COMPARISON_NOT_MASKED')
  })

  for (const [i, env] of sides.entries()) {
    await switchEnvironment(parent, env)
    for (const { item } of records[i].values()) {
      await action('delete_compare_entry', async () => {
        const owned = await ownedRow(env, item)
        await owned.getByRole('checkbox', { name: item.key, exact: true }).check(opts)
        await root.getByText('1 selected', { exact: true }).waitFor(visible)
        await button('Delete selected').click(opts)
        await dialog.getByText('Permanently delete 1 selected variables from ' + env.name + '?', { exact: true }).waitFor(visible)
        await dialog.getByText(item.key, { exact: true }).waitFor(visible)
        await mutate('POST', 'collections/' + env.id + '/variables/bulk-delete', { ids: [item.id] }, 'Delete', () => {
          ownership.variables.delete(item.id)
          return item
        }, { status: 204 })
        await row(item.key).waitFor({ ...opts, state: 'hidden' })
      })
    }
    ownership.emptyEnvironment(env, parent)
    await root.getByText('No variables yet.', { exact: true }).waitFor(visible)
  }
  await switchEnvironment(parent, left)
}
