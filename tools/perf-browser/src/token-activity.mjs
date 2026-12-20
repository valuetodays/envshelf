// All writes are issued by the actual UI with one exact permit at a time.
export async function runTokenActivity(page, config, parent, env, { ownership, selected, action, mutate, check, safe, runId }) {
  const opts = { timeout: config.timeoutMs }
  const visible = { ...opts, state: 'visible' }
  const hidden = { ...opts, state: 'hidden' }
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const section = page.locator('.token-management')
  const editor = page.getByTestId('token-editor-dialog')
  const receipt = page.getByTestId('token-secret-dialog')
  const detail = page.getByTestId('token-detail-dialog')
  const name = 'perf-' + runId + '-token'
  const row = section.locator('tbody tr').filter({ has: page.getByText(name, { exact: true }) })
  let item

  async function idle(scope) {
    await scope.and(page.locator('[aria-busy=false]')).waitFor(visible)
    safe()
  }

  function observed(path, query = () => true) {
    return page.waitForResponse(res => {
      const url = new URL(res.url())
      return url.origin === config.origin && url.pathname === '/api/v1/' + path &&
        res.request().method() === 'GET' && query(url.searchParams)
    }, opts)
  }

  async function confirmed(label, submit) {
    let accepted = false
    const handler = async prompt => {
      accepted = prompt.type() === 'confirm' && prompt.message().includes(name)
      if (accepted) {
        await prompt.accept()
      } else {
        await prompt.dismiss()
      }
    }
    page.once('dialog', handler)
    try {
      await submit(() => button(label, detail).click(opts))
      check(accepted, 'TOKEN_CONFIRMATION_MISMATCH')
    } finally {
      page.off('dialog', handler)
    }
  }

  await action('create_token', async () => {
    await selected(parent, env)
    await button('Settings').click(opts)
    await button('Access Tokens').click(opts)
    await idle(section)
    check(await row.count() === 0)
    await button('Create token', section).click(opts)
    await editor.waitFor(visible)
    await editor.getByLabel('Token name').fill(name, opts)
    await editor.getByLabel('Expiration', { exact: true }).selectOption('never', opts)
    const group = editor.locator('.token-folder').filter({ has: page.getByText(parent.name, { exact: true }) })
    check(await group.count() === 1)
    const grant = group.getByRole('checkbox', { name: env.name, exact: true })
    check(await grant.getAttribute('value', opts) === String(env.id))
    await grant.check(opts)
    check(await editor.getByRole('checkbox', { checked: true }).count() === 1)
    ownership.environment(env, parent)
    item = await mutate('POST', 'tokens', { name, expiresAt: null, collectionIds: [env.id],
      ipWhitelist: { enabled: false, entries: [] } }, () => button('Create token', editor).click(opts),
    data => ownership.addToken(data, parent, env, name), { save: false })
    await receipt.waitFor(visible)
    const secretField = receipt.getByLabel('One-time access token', { exact: true })
    // Never persist, copy, or log this disposable credential.
    check(/^esat_[A-Za-z0-9_-]{43}$/.test(await secretField.inputValue(opts)), 'TOKEN_RECEIPT_MISMATCH')
    await button('I saved it', receipt).click(opts)
    await receipt.waitFor(hidden)
    check(await secretField.inputValue(opts) === '', 'TOKEN_RECEIPT_NOT_CLEARED')
    await idle(section)
  })

  await action('view_token', async () => {
    ownership.token(item, parent, env)
    await row.waitFor(visible)
    check(await row.count() === 1)
    const [response] = await Promise.all([observed('tokens/' + item.id), button('View', row).click(opts)])
    check(response.status() === 200, 'TOKEN_DETAIL_MISMATCH')
    const data = await response.json()
    check(data.id === item.id && data.name === name && data.revision === item.revision &&
      data.status === 'active' && data.collectionCount === 1 && data.collectionIds?.length === 1 &&
      data.collectionIds[0] === env.id && data.ipWhitelist?.enabled === false &&
      data.ipWhitelist.entries?.length === 0 && !('token' in data), 'TOKEN_DETAIL_MISMATCH')
    await detail.getByRole('heading', { name, exact: true }).waitFor(visible)
    await detail.getByText('Active', { exact: true }).waitFor(visible)
    await detail.getByRole('list').getByText(parent.name + ' / ' + env.name, { exact: true }).waitFor(visible)
    check(await detail.locator('pre').count() === 1)
    const command = await detail.locator('pre').textContent(opts)
    check(command.includes('/api/v1/collections/' + env.id + '/export') &&
      command.includes('$ENV_TOKEN') && !command.includes('esat_'), 'TOKEN_COMMAND_MISMATCH')
    await idle(section)
  })

  await action('revoke_token', async () => {
    ownership.token(item, parent, env)
    check(item.status === 'active')
    await confirmed('Revoke', click => mutate('POST', 'tokens/' + item.id + '/revoke',
      { revision: item.revision }, click, data => ownership.revokeToken(data, item, parent, env), { save: false }))
    await detail.getByText('Revoked', { exact: true }).waitFor(visible)
    await idle(section)
  })

  await action('delete_token', async () => {
    ownership.token(item, parent, env)
    check(item.status === 'revoked')
    await confirmed('Delete', click => mutate('DELETE', 'tokens/' + item.id,
      { revision: item.revision }, click, () => ownership.deleteToken(item, parent, env), { save: false }))
    await detail.waitFor(hidden)
    await idle(section)
    await row.waitFor(hidden)
  })

  await action('query_token_activity', async () => {
    await button('Activity Log').click(opts)
    const log = page.locator('.activity-log')
    await idle(log)
    for (const event of ['create', 'revoke', 'delete']) {
      const kind = 'access_token.' + event
      await log.locator('input[list=activity-actions]').fill(kind, opts)
      const [response] = await Promise.all([
        observed('activity', params => params.get('action') === kind && params.get('offset') === '0'),
        button('Apply filters', log).click(opts),
      ])
      check(response.status() === 200, 'TOKEN_ACTIVITY_MISMATCH')
      const data = await response.json()
      const matches = data.items?.filter(entry => entry.action === kind && entry.actorType === 'user' &&
        entry.targetType === 'access_token' && String(entry.targetId) === String(item.id) && entry.outcome === 'success')
      check(matches?.length === 1 && data.items.every(entry => entry.action === kind), 'TOKEN_ACTIVITY_MISMATCH')
      await idle(log)
      const activityRow = log.locator('tbody tr').filter({ has: page.getByText('Access token #' + item.id, { exact: true }) })
      await activityRow.getByText('Success', { exact: true }).waitFor(visible)
    }
    await button('Reset filters', log).click(opts)
    await idle(log)
    await button('Projects').click(opts)
  })
}
