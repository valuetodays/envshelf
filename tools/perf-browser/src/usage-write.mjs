import { withUsageRequests } from './usage-common.mjs'

export function usageWriteActions(page, config, { ownership, selected, masked, mutate, check, safe }) {
  const root = page.locator('.workspace')
  const dialog = root.getByRole('dialog')
  const opts = { timeout: config.timeoutMs }
  const visible = { ...opts, state: 'visible' }
  const button = (name, scope = root) => scope.getByRole('button', { name, exact: true })
  const row = key => root.locator('tbody tr').filter({ has: page.getByRole('checkbox', { name: key, exact: true }) })
  const project = name => root.locator('aside .branch').filter({ has: page.getByText(name, { exact: true }) })

  async function searchProject(parent, env, ownedProjects) {
    await selected(parent, env)
    for (const item of ownedProjects) {
      ownership.project(item)
      check(await project(item.name).count() === 1)
    }
    const search = root.locator('aside .project-search')
    const branches = root.locator('aside .branch')
    const total = await branches.count()
    await withUsageRequests(page, config.origin, 0, async () => {
      check(await search.count() === 1 && await search.inputValue(opts) === '')
      await search.fill(parent.name.toUpperCase(), opts)
      await project(parent.name).waitFor(visible)
      check(await branches.count() === 1, 'USAGE_SEARCH_MISMATCH')
      await search.fill(parent.name + '-no-match', opts)
      await project(parent.name).waitFor({ ...opts, state: 'hidden' })
      await root.getByText('No matching projects.', { exact: true }).waitFor(visible)
      check(await branches.count() === 0, 'USAGE_SEARCH_MISMATCH')
      await search.fill('', opts)
      for (const item of ownedProjects) {
        await project(item.name).waitFor(visible)
        check(await project(item.name).count() === 1)
      }
      check(await branches.count() === total, 'USAGE_SEARCH_MISMATCH')
      await selected(parent, env)
      safe()
    }, check)
  }

  async function editMetadata(parent, env, entry, key, remark) {
    const { item } = entry
    const r = await masked(parent, env, item)
    check(await row(key).count() === 0)
    await button('Edit metadata', r).click(opts)
    await dialog.getByRole('heading', { name: 'Edit metadata', exact: true }).waitFor(visible)
    check(await dialog.locator('input').inputValue(opts) === item.key)
    await dialog.locator('input').fill(key, opts)
    await dialog.locator('textarea').fill(remark, opts)
    const old = item.key
    await mutate('PATCH', 'variables/' + item.id, { key, remark }, 'Save', () => {
      ownership.variable(item, parent, env)
      item.key = key
      return item
    })
    const updated = await masked(parent, env, item)
    check(await row(old).count() === 0)
    check(await updated.locator('td:nth-child(4)').textContent(opts) === remark, 'VARIABLE_METADATA_MISMATCH')
  }

  async function editValue(parent, env, entry, value) {
    const { item } = entry
    const r = await masked(parent, env, item)
    await mutate('POST', 'variables/' + item.id + '/reveal', { purpose: 'edit' },
      () => button('Edit value', r).click(opts), data => {
        check(data?.id === item.id && data.value === entry.value, 'VARIABLE_VALUE_MISMATCH')
        return item
      }, { save: false })
    await dialog.getByRole('heading', { name: 'Edit value', exact: true }).waitFor(visible)
    const editor = dialog.locator('textarea')
    check(await editor.inputValue(opts) === entry.value, 'VARIABLE_VALUE_MISMATCH')
    await editor.fill(value, opts)
    await mutate('PATCH', 'variables/' + item.id, { value }, 'Save', () => {
      ownership.variable(item, parent, env)
      return item
    })
    entry.value = value
    await masked(parent, env, item)
  }

  return { searchProject, editMetadata, editValue }
}
