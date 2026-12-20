// All values are small synthetic fixture strings. Do not persist their values,
// read the user's existing clipboard, or include plaintext in failure evidence.
export async function runVariables(page, config, parent, env, { ownership, selected, action, mutate, check, safe }) {
  const root = page.locator('.workspace')
  const dialog = root.getByRole('dialog')
  const button = (name, scope = root) => scope.getByRole('button', { name, exact: true })
  const opts = { timeout: config.timeoutMs }
  const visible = { ...opts, state: 'visible' }
  const row = key => root.locator('tbody tr').filter({ has: page.getByRole('checkbox', { name: key, exact: true }) })
  const valueCell = item => row(item.key).locator('td:nth-child(3) code')
  const initial = 'synthetic-value-α\nsecond-line'
  const updated = ' synthetic-value-β '
  const search = root.getByRole('searchbox', { name: 'Search keys' })

  async function ownedRow(item) {
    ownership.variable(item, parent, env)
    await selected(parent, env)
    await row(item.key).waitFor(visible)
    check(await row(item.key).count() === 1)
    check(await row(item.key).getByRole('checkbox', { name: item.key, exact: true }).inputValue(opts) === String(item.id))
    safe()
    return row(item.key)
  }

  async function masked(item) {
    await ownedRow(item)
    await valueCell(item).filter({ hasText: /^••••••••$/ }).waitFor(visible)
  }

  async function create(key, value, remark) {
    let item
    await action('create_variable', async () => {
      await selected(parent, env)
      check(await row(key).count() === 0)
      await button('Add variable').click(opts)
      await dialog.getByRole('heading', { name: 'Add variable', exact: true }).waitFor(visible)
      await dialog.locator('input').fill(key, opts)
      await dialog.locator('textarea').nth(0).fill(value, opts)
      await dialog.locator('textarea').nth(1).fill(remark, opts)
      item = await mutate('POST', 'collections/' + env.id + '/variables', { key, value, remark }, 'Save',
        data => ownership.addVariable(data, parent, env, key, remark))
      await masked(item)
      check(await row(item.key).locator('td:nth-child(4)').textContent(opts) === remark, 'VARIABLE_METADATA_MISMATCH')
    })
    return item
  }

  async function fetchValue(item, expected, purpose, label) {
    const owned = await ownedRow(item)
    await mutate('POST', 'variables/' + item.id + '/reveal', { purpose },
      () => button(label, owned).click(opts), data => {
        check(data?.id === item.id && data.value === expected, 'VARIABLE_VALUE_MISMATCH')
        return item
      }, { save: false })
  }

  async function revealAndHide(item, expected) {
    await action('reveal_variable', async () => {
      await masked(item)
      await fetchValue(item, expected, 'reveal', 'Reveal')
      await button('Hide', row(item.key)).waitFor(visible)
      check(await valueCell(item).textContent(opts) === (expected || '(empty)'), 'VARIABLE_VALUE_MISMATCH')
    })
    await action('hide_variable', async () => {
      await button('Hide', await ownedRow(item)).click(opts)
      await masked(item)
      if (expected) {
        check(!(await root.textContent(opts)).includes(expected), 'VARIABLE_NOT_MASKED')
      }
    })
  }

  async function rename(item, key, remark) {
    await action('edit_variable_metadata', async () => {
      const owned = await ownedRow(item)
      check(await row(key).count() === 0)
      await button('Edit metadata', owned).click(opts)
      await dialog.getByRole('heading', { name: 'Edit metadata', exact: true }).waitFor(visible)
      check(await dialog.locator('input').inputValue(opts) === item.key)
      await dialog.locator('input').fill(key, opts)
      await dialog.locator('textarea').fill(remark, opts)
      const old = item.key
      await mutate('PATCH', 'variables/' + item.id, { key, remark }, 'Save', () => {
        item.key = key
        return item
      })
      await masked(item)
      check(await row(old).count() === 0)
      check(await row(key).locator('td:nth-child(4)').textContent(opts) === remark, 'VARIABLE_METADATA_MISMATCH')
    })
  }

  async function editValue(item, before, after) {
    await action('edit_variable_value', async () => {
      await fetchValue(item, before, 'edit', 'Edit value')
      await dialog.getByRole('heading', { name: 'Edit value', exact: true }).waitFor(visible)
      const editor = dialog.locator('textarea')
      check(await editor.inputValue(opts) === before, 'VARIABLE_VALUE_MISMATCH')
      await editor.fill(after, opts)
      await mutate('PATCH', 'variables/' + item.id, { value: after }, 'Save', () => item)
      await masked(item)
    })
  }

  async function copy(item, expected, kind) {
    await action('copy_variable_' + kind, async () => {
      await masked(item)
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: config.origin })
      try {
        safe()
        await page.evaluate(() => navigator.clipboard.writeText(''))
        if (kind === 'value') {
          await fetchValue(item, expected, 'copy', 'Copy value')
        } else {
          await button('Copy key', await ownedRow(item)).click(opts)
        }
        await root.getByText('Copied.', { exact: true }).waitFor(visible)
        check(await page.evaluate(async text => (await navigator.clipboard.readText()) === text, expected),
          'CLIPBOARD_MISMATCH')
        await masked(item)
      } finally {
        // Clear even on failure. The driver never reads/saves the preexisting clipboard.
        check(new URL(page.url()).origin === config.origin, 'TARGET_MISMATCH')
        await page.evaluate(() => navigator.clipboard.writeText(''))
        check(await page.evaluate(async () => (await navigator.clipboard.readText()) === ''), 'CLIPBOARD_CLEANUP_FAILED')
      }
    })
  }

  async function remove(item) {
    await action('delete_variable', async () => {
      const owned = await ownedRow(item)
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
      await selected(parent, env)
    })
  }

  await selected(parent, env)
  await root.getByText('No variables yet.', { exact: true }).waitFor(visible)
  const a = await create('PERF_ALPHA', initial, 'fixture remark')
  const b = await create('PERF_BETA', '', '')
  await action('search_variable', async () => {
    await ownedRow(a)
    await ownedRow(b)
    await search.fill('perf_alpha', opts)
    await ownedRow(a)
    check(await row(b.key).count() === 0)
    await search.fill('PERF_NO_MATCH', opts)
    await root.getByText('No matching keys.', { exact: true }).waitFor(visible)
    check(await root.locator('tbody tr').count() === 0)
    await search.fill('', opts)
    await ownedRow(a)
    await ownedRow(b)
  })
  await revealAndHide(b, '')
  await rename(a, 'PERF_ALPHA_RENAMED', 'updated fixture remark')
  await revealAndHide(a, initial)
  await editValue(a, initial, updated)
  await revealAndHide(a, updated)
  await copy(a, a.key, 'key')
  await copy(a, updated, 'value')
  await remove(a)
  await masked(b)
  await remove(b)
  await root.getByText('No variables yet.', { exact: true }).waitFor(visible)
  ownership.emptyEnvironment(env, parent)
}
