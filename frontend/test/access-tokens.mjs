import { assertSettingsTable } from './table-layout.mjs'
import assert from 'node:assert/strict'

export async function accessTokens(page, lan, loginOwner) {
  const nav = page.getByRole('button', { name: 'Settings', exact: true })
  const resourceReads = []
  const observeResources = req => {
    const path = new URL(req.url()).pathname
    if (req.method() === 'GET' && (path === '/api/v1/tokens/grant-resources' || /^\/api\/v1\/folders(?:\/\d+\/collections)?$/.test(path))) {
      resourceReads.push(path)
    }
  }
  await nav.click()
  page.on('request', observeResources)
  await page.getByRole('button', { name: 'Access Tokens', exact: true }).click()
  const section = page.locator('.token-management')
  const failureText = 'Could not copy to the clipboard. Check browser clipboard permissions or use a secure connection.'
  async function verifyCopy(dialog, action, expected) {
    const success = dialog.getByText('Copied to clipboard.', { exact: true })
    const failure = dialog.getByText(failureText, { exact: true })
    await action.click()
    await success.or(failure).waitFor()
    if (await success.isVisible()) {
      let copied
      if (lan) {
        await dialog.evaluate(el => {
          const probe = document.createElement('textarea')
          probe.className = 'clipboard-probe'
          el.appendChild(probe)
        })
        const probe = dialog.locator('.clipboard-probe')
        try {
          await probe.focus()
          await probe.press('ControlOrMeta+v')
          copied = await probe.inputValue()
        } finally {
          await probe.evaluate(el => el.remove())
        }
      } else {
        copied = await page.evaluate(() => navigator.clipboard.readText())
      }
      assert.ok(copied.replace(/\r\n/g, '\n') === expected, 'Clipboard contents differ')
    } else {
      assert.ok(lan, 'Loopback clipboard must succeed')
      console.log('LAN token/command clipboard denied; explicit failure verified')
    }
    const textareas = await dialog.locator('textarea').count()
    await page.evaluate(() => {
      if (navigator.clipboard) {
        window.restoreTokenCopy = navigator.clipboard.writeText
        navigator.clipboard.writeText = async () => { throw new DOMException('Denied', 'NotAllowedError') }
      } else {
        window.restoreTokenCopy = document.execCommand
        document.execCommand = () => false
      }
    })
    try {
      await action.click()
      await failure.waitFor()
      assert.equal(await success.count(), 0)
      assert.equal(await dialog.locator('textarea').count(), textareas)
      assert.equal(await page.getByRole('dialog').count(), 1)
    } finally {
      await page.evaluate(() => {
        if (navigator.clipboard) {
          navigator.clipboard.writeText = window.restoreTokenCopy
        } else {
          document.execCommand = window.restoreTokenCopy
        }
        delete window.restoreTokenCopy
      })
    }
  }
  await section.getByRole('heading', { name: 'Access Tokens', exact: true }).waitFor()

  await page.locator('.token-management[aria-busy=false]').waitFor()
  assert.equal(resourceReads.length, 0, 'Listing tokens should not preload grants')
  const collections = await page.evaluate(async () => {
    const folderResponse = await fetch('/api/v1/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Token E2E' }),
    })
    if (!folderResponse.ok) {
      throw new Error('folder setup failed: ' + folderResponse.status)
    }
    const folder = await folderResponse.json()
    const createCollection = async name => {
      const response = await fetch('/api/v1/folders/' + folder.id + '/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      if (!response.ok) {
        throw new Error('collection setup failed: ' + response.status)
      }
      return await response.json()
    }
    return {
      first: await createCollection('browser-collection'),
      second: await createCollection('browser-collection-2'),
    }
  })
  const collection = collections.first
  const secondCollection = collections.second
  assert.ok(Number.isSafeInteger(collection.id) && collection.id > 0)
  assert.ok(Number.isSafeInteger(secondCollection.id) && secondCollection.id > collection.id)

  const assertGrantRead = () => assert.deepEqual(resourceReads.splice(0), ['/api/v1/tokens/grant-resources'])
  // A mismatched parent must not open an editor with invalid grant choices.
  await page.route('**/api/v1/tokens/grant-resources', route => route.fulfill({
    json: [{ folder: { id: 1, name: 'A' }, collections: [{ id: 1, folderId: 2, name: 'dev' }] }],
  }), { times: 1 })
  await section.getByRole('button', { name: 'Create token', exact: true }).click()
  await section.locator(':scope > [role=alert]').waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  assertGrantRead()

  await section.getByRole('button', { name: 'Create token', exact: true }).click()
  let dialog = page.getByRole('dialog')
  await dialog.getByLabel('Token name').fill('browser-token')
  assertGrantRead()
  page.off('request', observeResources)
  assert.equal(await dialog.getByRole('checkbox', { name: 'Enable token IP whitelist' }).isChecked(), false)
  const expirySelect = dialog.getByLabel('Expiration', { exact: true })
  assert.equal(await expirySelect.inputValue(), '90')
  const expiryOptions = await expirySelect.locator('option').evaluateAll(options => options.map(option => option.value))
  assert.deepEqual(expiryOptions, ['7', '30', '90', '365', 'custom', 'never'])
  await expirySelect.selectOption('custom')
  await dialog.getByText(/Local time zone:/).waitFor()
  await expirySelect.selectOption('90')
  await dialog.getByText('No environments selected. This token will not be able to export any environment.').waitFor()
  await dialog.getByRole('checkbox', { name: 'browser-collection', exact: true }).check()
  await dialog.getByRole('checkbox', { name: 'browser-collection-2', exact: true }).check()
  await dialog.getByRole('button', { name: 'Create token', exact: true }).click()

  dialog = page.getByTestId('token-secret-dialog')
  await dialog.getByText('This secret is shown only once. Copy it and store it in a secure secret manager. EnvShelf cannot retrieve it later.').waitFor()
  const secret = await dialog.getByLabel('One-time access token', { exact: true }).inputValue()
  if (process.env.ENVSHELF_EXP_SECRET_SCAN === '1') {
    console.log('TOK_SECRET ' + secret)
  }
  assert.ok(/^esat_[A-Za-z0-9_-]{43}$/.test(secret), 'created credential format mismatch')
  assert.equal(secret.length, 48)
  assert.deepEqual(await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    (await indexedDB.databases()).length,
    document.cookie,
  ]), [0, 0, 0, ''])

  if (!lan) {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  }
  await verifyCopy(dialog, dialog.getByRole('button', { name: 'Copy token', exact: true }), secret)
  await dialog.getByRole('button', { name: 'I saved it', exact: true }).click()
  await page.locator('[data-testid="token-secret-dialog"]').waitFor({ state: 'hidden' })
  assert.equal(await page.locator('[data-testid="token-secret-dialog"] textarea').inputValue(), '')
  assert.ok(!(await page.content()).includes(secret))

  await section.locator('.token-toolbar select').selectOption('active')
  const row = section.locator('.tokens-table tbody tr').filter({ hasText: 'browser-token' })
  page.on('request', observeResources)
  await row.getByRole('button', { name: 'View', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByText('ID', { exact: true }).waitFor()
  await dialog.getByText('Not revoked', { exact: true }).waitFor()
  await dialog.getByRole('list').getByText('Token E2E / browser-collection', { exact: true }).waitFor()
  await dialog.getByRole('list').getByText('Token E2E / browser-collection-2', { exact: true }).waitFor()
  assert.ok(!(await dialog.textContent()).includes(secret))
  assertGrantRead()
  page.off('request', observeResources)
  const command = await dialog.locator('pre').first().textContent()
  assert.ok(command.includes('$ENV_TOKEN'))
  assert.ok(command.includes('/api/v1/collections/' + collection.id + '/export'))
  assert.ok(command.includes(new URL(page.url()).origin))
  assert.ok(!command.includes(secret))
  await verifyCopy(dialog, dialog.getByRole('button', { name: 'Copy command', exact: true }).first(), command)
  const detailHeader = dialog.locator('.token-detail-header')
  assert.equal(await detailHeader.getByRole('heading', { name: 'browser-token', exact: true }).count(), 1)
  await detailHeader.getByText('Active', { exact: true }).waitFor()
  const closeDetails = detailHeader.getByRole('button', { name: 'Close token details' })
  await dialog.evaluate(el => { el.scrollTop = el.scrollHeight })
  assert.ok(await closeDetails.evaluate(el => {
    const dialog = el.closest('dialog').getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    return rect.top >= dialog.top && rect.bottom <= dialog.bottom
  }), 'Close control must remain in view while scrolling')
  await closeDetails.click()
  await page.locator('[data-testid="token-detail-dialog"]').waitFor({ state: 'hidden' })
  await row.getByRole('button', { name: 'View', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: 'browser-token', exact: true }).waitFor()

  const tokenID = await page.evaluate(async () => {
    const response = await fetch('/api/v1/tokens?limit=200&offset=0')
    const items = await response.json()
    return items.find(item => item.name === 'browser-token')?.id
  })
  assert.ok(Number.isSafeInteger(tokenID) && tokenID > 0)
  const beforeEdit = await page.evaluate(async id => {
    const response = await fetch('/api/v1/tokens/' + id)
    return await response.json()
  }, tokenID)
  const expiryDays = (new Date(beforeEdit.expiresAt).getTime() - Date.now()) / 86400000
  assert.ok(expiryDays > 89.9 && expiryDays < 90.1, 'new tokens must default to 90 days')
  assert.equal(beforeEdit.revision, 1)
  assert.deepEqual(beforeEdit.ipWhitelist, { enabled: false, entries: [] })
  assert.deepEqual(beforeEdit.collectionIds, [collection.id, secondCollection.id])

  page.on('request', observeResources)
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Token name').fill('browser-token-renamed')
  assertGrantRead()
  page.off('request', observeResources)
  await dialog.getByLabel('Expiration', { exact: true }).selectOption('30')
  await dialog.getByRole('checkbox', { name: 'browser-collection-2', exact: true }).uncheck()
  await dialog.getByRole('checkbox', { name: 'Enable token IP whitelist' }).check()
  await dialog.getByText('Add at least one IP address or CIDR before enabling.').waitFor()
  await dialog.getByLabel('Allowed IP addresses or CIDRs (one per line)').fill('192.0.2.10\n2001:db8::/32')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: 'browser-token-renamed', exact: true }).waitFor()
  await dialog.getByRole('list').getByText('Token E2E / browser-collection', { exact: true }).waitFor()
  assert.equal(await dialog.getByRole('list').getByText('Token E2E / browser-collection-2', { exact: true }).count(), 0)
  const afterEdit = await page.evaluate(async id => {
    const response = await fetch('/api/v1/tokens/' + id)
    return await response.json()
  }, tokenID)
  assert.equal(afterEdit.revision, 2)
  assert.deepEqual(afterEdit.ipWhitelist, { enabled: true, entries: ['192.0.2.10/32', '2001:db8::/32'] })
  await dialog.getByText('Token IP whitelist enabled', { exact: true }).waitFor()
  assert.deepEqual(afterEdit.collectionIds, [collection.id])
  const editedExpiryDays = (new Date(afterEdit.expiresAt).getTime() - Date.now()) / 86400000
  assert.ok(editedExpiryDays > 29.9 && editedExpiryDays < 30.1)

  await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  dialog = page.getByRole('dialog')
  const afterNoOp = await page.evaluate(async id => {
    const response = await fetch('/api/v1/tokens/' + id)
    return await response.json()
  }, tokenID)
  assert.equal(afterNoOp.revision, afterEdit.revision)
  assert.equal(afterNoOp.updatedAt, afterEdit.updatedAt, 'no-op UI save must not update the token')

  await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Token name').fill('stale-ui-name')
  const external = await page.evaluate(async id => {
    const currentResponse = await fetch('/api/v1/tokens/' + id)
    const current = await currentResponse.json()
    const updateResponse = await fetch('/api/v1/tokens/' + id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: current.revision, name: 'external-change' }),
    })
    return updateResponse.status
  }, tokenID)
  assert.equal(external, 200)
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await page.locator('[data-testid="token-editor-dialog"]').waitFor({ state: 'hidden' })
  dialog = page.locator('[data-testid="token-detail-dialog"]')
  await dialog.getByRole('heading', { name: 'external-change', exact: true }).waitFor()
  await dialog.getByRole('alert').filter({ hasText: 'This token changed elsewhere.' }).waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Delete', exact: true }).count(), 0, 'active tokens must not offer permanent deletion')

  page.once('dialog', prompt => prompt.accept())
  await dialog.getByRole('button', { name: 'Revoke', exact: true }).click()
  await dialog.getByText('Revoked', { exact: true }).waitFor()
  await dialog.getByText('Revoked at', { exact: true }).waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Revoke', exact: true }).count(), 0)
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Token name').fill('revoked-renamed')
  assert.equal(await dialog.getByLabel('Expiration', { exact: true }).isDisabled(), true)
  for (const checkbox of await dialog.getByRole('checkbox').all()) {
    assert.equal(await checkbox.isDisabled(), true)
  }
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: 'revoked-renamed', exact: true }).waitFor()
  await dialog.getByRole('button', { name: 'Delete', exact: true }).waitFor()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()

  await section.locator('.token-toolbar select').selectOption('revoked')
  const revokedRow = section.locator('.tokens-table tbody tr').filter({ hasText: 'revoked-renamed' })
  await revokedRow.getByRole('button', { name: 'View', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByText('Revoked', { exact: true }).waitFor()
  page.once('dialog', prompt => prompt.dismiss())
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await dialog.getByText('Revoked', { exact: true }).waitFor()
  page.once('dialog', prompt => prompt.accept())
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.locator('[data-testid="token-detail-dialog"]').waitFor({ state: 'hidden' })

  await section.locator('.token-toolbar select').selectOption('all')
  await section.getByRole('button', { name: 'Create token', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Token name').fill('browser-expired')
  await dialog.getByLabel('Expiration', { exact: true }).selectOption('custom')
  const customExpiry = await page.evaluate(() => {
    const value = new Date(Date.now() + 15000)
    const pad = number => String(number).padStart(2, '0')
    const millis = String(value.getMilliseconds()).padStart(3, '0')
    return value.getFullYear() + '-' + pad(value.getMonth() + 1) + '-' + pad(value.getDate()) +
      'T' + pad(value.getHours()) + ':' + pad(value.getMinutes()) + ':' + pad(value.getSeconds()) + '.' + millis
  })
  await dialog.getByLabel('Expires at', { exact: true }).fill(customExpiry)
  await dialog.getByText('No environments selected. This token will not be able to export any environment.').waitFor()
  await dialog.getByRole('button', { name: 'Create token', exact: true }).click()
  dialog = page.getByTestId('token-secret-dialog')
  await dialog.waitFor({ state: 'visible' })
  const expiredSecret = await dialog.getByLabel('One-time access token', { exact: true }).inputValue()
  if (process.env.ENVSHELF_EXP_SECRET_SCAN === '1') {
    console.log('TOK_SECRET ' + expiredSecret)
  }
  assert.ok(/^esat_[A-Za-z0-9_-]{43}$/.test(expiredSecret))
  await dialog.getByRole('button', { name: 'I saved it', exact: true }).click()
  await page.waitForTimeout(16000)
  await section.locator('.token-toolbar select').selectOption('expired')
  const expiredRow = section.locator('.tokens-table tbody tr').filter({ hasText: 'browser-expired' })
  await expiredRow.getByRole('button', { name: 'View', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByText('Expired', { exact: true }).waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Delete', exact: true }).count(), 1)
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
  dialog = page.getByRole('dialog')
  assert.equal(await dialog.getByLabel('Expiration', { exact: true }).isDisabled(), true)
  for (const checkbox of await dialog.getByRole('checkbox').all()) {
    assert.equal(await checkbox.isDisabled(), true)
  }
  await dialog.getByLabel('Token name').fill('browser-expired-renamed')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: 'browser-expired-renamed', exact: true }).waitFor()
  await dialog.getByText('Expired', { exact: true }).waitFor()
  page.once('dialog', prompt => prompt.accept())
  await dialog.getByRole('button', { name: 'Revoke', exact: true }).click()
  await dialog.getByText('Revoked', { exact: true }).waitFor()
  page.once('dialog', prompt => prompt.accept())
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.locator('[data-testid="token-detail-dialog"]').waitFor({ state: 'hidden' })

  const paginationStatuses = await page.evaluate(async () => {
    const statuses = []
    for (let offset = 0; offset < 101; offset += 10) {
      const batchSize = Math.min(10, 101 - offset)
      const batch = await Promise.all(Array.from({ length: batchSize }, async (_, index) => {
        const tokenIndex = offset + index
        const name = 'pagination-' + String(tokenIndex).padStart(3, '0') + (tokenIndex === 1 ? '-long-name-' + 'X'.repeat(100) : '')
        const response = await fetch('/api/v1/tokens', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, expiresAt: tokenIndex === 1 ? new Date(Date.now() + 86400000).toISOString() : null, collectionIds: [] }),
        })
        await response.arrayBuffer()
        return response.status
      }))
      statuses.push(...batch)
    }
    return statuses
  })
  assert.equal(paginationStatuses.length, 101)
  assert.ok(paginationStatuses.every(status => status === 200), 'could not seed the 101-token pagination fixture')
  await section.locator('.token-toolbar select').selectOption('active')
  await section.locator('.token-pagination').getByText('Page 1', { exact: true }).waitFor()
  await section.locator('.token-pagination').getByRole('button', { name: 'Next', exact: true }).click()
  await section.locator('.token-pagination').getByText('Page 2', { exact: true }).waitFor()
  assert.equal(await section.locator('.tokens-table tbody tr').count(), 1)
  await section.locator('.tokens-table tbody tr').filter({ hasText: 'pagination-100' }).waitFor()
  await section.locator('.token-pagination').getByRole('button', { name: 'Previous', exact: true }).click()
  await section.locator('.token-pagination').getByText('Page 1', { exact: true }).waitFor()
  await section.locator('.tokens-table tbody tr').filter({ hasText: 'pagination-000' }).waitFor()
  await assertSettingsTable(section.locator('.tokens-table'), ['Name', 'Status', 'Environments', 'Revision', 'Expires (UTC)', 'IP Whitelist', 'Actions'], page, 2)
  resourceReads.length = 0
  page.on('request', observeResources)
  await section.locator('.tokens-table tbody tr').filter({ hasText: 'pagination-000' }).getByRole('button', { name: 'View' }).click()
  await page.getByTestId('token-detail-dialog').waitFor()
  assert.equal(resourceReads.length, 0, 'Zero-grant detail needs no resource names')
  page.off('request', observeResources)
  await page.getByTestId('token-detail-dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
  const datedRow = section.locator('.tokens-table tbody tr').filter({ hasText: 'pagination-001-long-name' })
  assert.match(await datedRow.locator('.table-time').innerText(), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  assert.equal(await section.locator('.tokens-table tbody tr').filter({ hasText: 'pagination-000' }).locator('.table-time').innerText(), 'Never')

  await section.getByRole('button', { name: 'Create token', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Token name').fill('logout-cleanup-token')
  await dialog.getByText('No environments selected. This token will not be able to export any environment.').waitFor()
  await dialog.getByRole('button', { name: 'Create token', exact: true }).click()
  dialog = page.getByTestId('token-secret-dialog')
  await dialog.waitFor({ state: 'visible' })
  const logoutSecret = await dialog.getByLabel('One-time access token', { exact: true }).inputValue()
  if (process.env.ENVSHELF_EXP_SECRET_SCAN === '1') {
    console.log('TOK_SECRET ' + logoutSecret)
  }
  assert.ok(/^esat_[A-Za-z0-9_-]{43}$/.test(logoutSecret))
  await page.evaluate(() => {
    const secretDialog = document.querySelector('[data-testid="token-secret-dialog"]')
    if (!(secretDialog instanceof HTMLDialogElement)) {
      throw new Error('one-time secret dialog is missing')
    }
    secretDialog.close()
  })
  assert.equal(await page.locator('[data-testid="token-secret-dialog"] textarea').inputValue(), logoutSecret)
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.getByLabel('Username', { exact: true }).waitFor()
  assert.equal(await page.locator('[data-testid="token-secret-dialog"]').count(), 0, 'sign-out must unmount and clear the one-time secret')
  assert.deepEqual(await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    (await indexedDB.databases()).length,
    document.cookie,
  ]), [0, 0, 0, ''])

  await loginOwner()
  await nav.click()
  await page.getByRole('button', { name: 'Access Tokens', exact: true }).click()
  await section.getByRole('heading', { name: 'Access Tokens', exact: true }).waitFor()
  await section.getByRole('button', { name: 'Create token', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Token name').fill('session-loss-token')
  await dialog.getByText('No environments selected. This token will not be able to export any environment.').waitFor()
  await dialog.getByRole('button', { name: 'Create token', exact: true }).click()
  dialog = page.getByTestId('token-secret-dialog')
  await dialog.waitFor({ state: 'visible' })
  const sessionSecret = await dialog.getByLabel('One-time access token', { exact: true }).inputValue()
  if (process.env.ENVSHELF_EXP_SECRET_SCAN === '1') {
    console.log('TOK_SECRET ' + sessionSecret)
  }
  assert.ok(/^esat_[A-Za-z0-9_-]{43}$/.test(sessionSecret), 'session-loss credential format mismatch')
  const zeroGrant = await page.evaluate(async () => {
    const response = await fetch('/api/v1/tokens?limit=200&offset=0')
    const items = await response.json()
    const token = items.find(item => item.name === 'session-loss-token')
    const detailResponse = await fetch('/api/v1/tokens/' + token.id)
    return await detailResponse.json()
  })
  assert.equal(zeroGrant.collectionCount, 0)
  assert.deepEqual(zeroGrant.collectionIds, [])
  await page.context().clearCookies()
  await section.locator('.token-toolbar select').evaluate(element => {
    element.value = 'active'
    element.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.getByLabel('Username', { exact: true }).waitFor()
  assert.equal(await page.locator('[data-testid="token-secret-dialog"]').count(), 0, 'session loss must clear the one-time secret')
  assert.ok(!(await page.content()).includes(sessionSecret))
  assert.ok((await page.content()).includes('Your session ended. Sign in again or check that your account is enabled.'))
  assert.deepEqual(await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    (await indexedDB.databases()).length,
    document.cookie,
  ]), [0, 0, 0, ''])
  console.log('Google Chrome Access Token CRUD, grants, lifecycle, pagination, one-time secret and cleanup checks passed for ' + (lan ? 'simulated LAN' : 'loopback'))
}

