import assert from 'node:assert/strict'

export async function accessTokens(page, lan) {
  const nav = page.getByRole('button', { name: 'Settings', exact: true })
  await nav.click()
  const section = page.locator('.token-management')
  await section.getByRole('heading', { name: 'Access Tokens', exact: true }).waitFor()

  const collection = await page.evaluate(async () => {
    const folderResponse = await fetch('/api/v1/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Token E2E' }),
    })
    if (!folderResponse.ok) {
      throw new Error('folder setup failed: ' + folderResponse.status)
    }
    const folder = await folderResponse.json()
    const collectionResponse = await fetch('/api/v1/folders/' + folder.id + '/collections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'browser-collection' }),
    })
    if (!collectionResponse.ok) {
      throw new Error('collection setup failed: ' + collectionResponse.status)
    }
    return await collectionResponse.json()
  })
  assert.ok(Number.isSafeInteger(collection.id) && collection.id > 0)

  await section.getByRole('button', { name: 'Create token', exact: true }).click()
  let dialog = page.getByRole('dialog')
  await dialog.getByLabel('Token name').fill('browser-token')
  const expirySelect = dialog.getByLabel('Expiration', { exact: true })
  assert.equal(await expirySelect.inputValue(), '90')
  const expiryOptions = await expirySelect.locator('option').evaluateAll(options => options.map(option => option.value))
  assert.deepEqual(expiryOptions, ['7', '30', '90', '365', 'custom', 'never'])
  await expirySelect.selectOption('custom')
  await dialog.getByText(/Local time zone:/).waitFor()
  await expirySelect.selectOption('90')
  await dialog.getByText('No collections selected. This token will not be able to export any collection.').waitFor()
  await dialog.getByRole('checkbox', { name: 'browser-collection', exact: true }).check()
  await dialog.getByRole('button', { name: 'Create token', exact: true }).click()

  dialog = page.getByRole('dialog')
  await dialog.getByText('This secret is shown only once. Copy it and store it in a secure secret manager. EnvShelf cannot retrieve it later.').waitFor()
  const secret = await dialog.locator('textarea').inputValue()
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
  await dialog.getByRole('button', { name: 'Copy token', exact: true }).click()
  if (lan) {
    await Promise.race([
      dialog.getByText('Copied to clipboard.', { exact: true }).waitFor(),
      dialog.getByText('Clipboard access failed. Select and copy the text manually.', { exact: true }).waitFor(),
    ])
  } else {
    await dialog.getByText('Copied to clipboard.', { exact: true }).waitFor()
    assert.ok(await page.evaluate(() => navigator.clipboard.readText()) === secret, 'clipboard did not receive the created credential')
  }
  await dialog.getByRole('button', { name: 'I saved it', exact: true }).click()
  await page.locator('[data-testid="token-secret-dialog"]').waitFor({ state: 'hidden' })
  assert.ok(!(await page.content()).includes(secret))

  await section.locator('.token-toolbar select').selectOption('active')
  const row = section.locator('article').filter({ hasText: 'browser-token' })
  await row.getByRole('button', { name: 'View', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.locator('li').filter({ hasText: 'Token E2E / browser-collection' }).waitFor()
  assert.ok(!(await dialog.textContent()).includes(secret))
  const command = await dialog.locator('pre').first().textContent()
  assert.ok(command.includes('$ENV_TOKEN'))
  assert.ok(command.includes('/api/v1/collections/' + collection.id + '/export'))
  assert.ok(command.includes(new URL(page.url()).origin))
  if (!lan) {
    await dialog.getByRole('button', { name: 'Copy command', exact: true }).click()
    await dialog.getByText('Copied to clipboard.', { exact: true }).waitFor()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    assert.ok(copied.includes('$ENV_TOKEN'))
    assert.ok(!copied.includes(secret))
  }

  const tokenID = await page.evaluate(async () => {
    const response = await fetch('/api/v1/tokens?limit=100&offset=0')
    const items = await response.json()
    return items.find(item => item.name === 'browser-token')?.id
  })
  assert.ok(Number.isSafeInteger(tokenID) && tokenID > 0)
  const expiryBeforeEdit = await page.evaluate(async id => {
    const response = await fetch('/api/v1/tokens/' + id)
    return (await response.json()).expiresAt
  }, tokenID)
  const expiryDays = (new Date(expiryBeforeEdit).getTime() - Date.now()) / 86400000
  assert.ok(expiryDays > 89.9 && expiryDays < 90.1, 'new tokens must default to 90 days')
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Token name').fill('browser-token-renamed')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: 'browser-token-renamed', exact: true }).waitFor()
  await dialog.locator('li').filter({ hasText: 'Token E2E / browser-collection' }).waitFor()
  const expiryAfterEdit = await page.evaluate(async id => {
    const response = await fetch('/api/v1/tokens/' + id)
    return (await response.json()).expiresAt
  }, tokenID)
  assert.equal(expiryAfterEdit, expiryBeforeEdit, 'renaming a token must preserve its exact expiry timestamp')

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

  page.once('dialog', prompt => prompt.accept())
  await dialog.getByRole('button', { name: 'Revoke', exact: true }).click()
  await dialog.getByText('Revoked', { exact: true }).waitFor()
  page.once('dialog', prompt => prompt.accept())
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.locator('[data-testid="token-detail-dialog"]').waitFor({ state: 'hidden' })

  await section.getByRole('button', { name: 'Create token', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Token name').fill('session-loss-token')
  await dialog.getByRole('button', { name: 'Create token', exact: true }).click()
  dialog = page.getByRole('dialog')
  const sessionSecret = await dialog.locator('textarea').inputValue()
  if (process.env.ENVSHELF_EXP_SECRET_SCAN === '1') {
    console.log('TOK_SECRET ' + sessionSecret)
  }
  assert.ok(/^esat_[A-Za-z0-9_-]{43}$/.test(sessionSecret), 'session-loss credential format mismatch')
  await page.context().clearCookies()
  await section.locator('.token-toolbar select').evaluate(element => {
    const select = element
    select.value = 'active'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.getByLabel('Username', { exact: true }).waitFor()
  assert.ok(!(await page.content()).includes(sessionSecret))
  assert.ok((await page.content()).includes('Your session ended. Sign in again or check that your account is enabled.'))
  assert.deepEqual(await page.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    (await indexedDB.databases()).length,
    document.cookie,
  ]), [0, 0, 0, ''])
  console.log('Chrome Access Token lifecycle, one-time secret, clipboard, stale revision and session cleanup passed')
}
