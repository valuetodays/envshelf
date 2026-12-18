import assert from 'node:assert/strict'

export async function imports(page, paste, signIn, restart) {
  const dialog = page.locator('dialog[open]')
  const button = name => page.getByRole('button', { name, exact: true })
  const click = name => button(name).click()
  const open = () => click('Import dotenv')
  const area = dialog.locator('textarea')
  const file = dialog.locator('input[type=file]')
  const select = dialog.locator('select')
  const apply = button('Apply import')
  async function preview() {
    const response = page.waitForResponse('**/import/preview')
    await click('Preview')
    const res = await response
    assert.equal(res.status(), 200)
    assert.ok(!(await res.text()).includes('synthetic'))
    await apply.waitFor()
    return res.request().postDataJSON()
  }
  async function commit() {
    await apply.click()
    await dialog.waitFor({ state: 'hidden' })
    await page.getByText('Changes saved.', { exact: true }).waitFor()
  }
  async function revisit() {
    await click('Group')
    await page.getByRole('button', { name: /^Dev/ }).click()
    await open()
    assert.equal(await area.inputValue(), '')
  }

  await open()
  await paste(area, 'A=synthetic\nA=x')
  await click('Preview')
  await dialog.getByText(/DUPLICATE_KEY/).waitFor()
  await file.setInputFiles({ name: 'invalid.env', mimeType: 'text/plain', buffer: Buffer.of(255) })
  await dialog.getByText(/valid UTF-8/).waitFor()
  const exact = '\ufeffA="synthetic\r\n中文🌿"\r\n'
  await file.setInputFiles({ name: 'test.env', mimeType: 'text/plain', buffer: Buffer.from(exact) })
  assert.ok((await preview()).content === exact)
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
  assert.ok(!(await dialog.locator('section').innerText()).includes('synthetic'))
  await commit()
  await click('Reveal')
  await page.getByText('synthetic 中文🌿').waitFor()
  await open()
  await area.fill('TEMP=synthetic')
  await preview()
  await restart()
  await apply.click()
  await dialog.getByText('Invalid preview. Preview again.').waitFor()
  assert.ok(await area.inputValue() === 'TEMP=synthetic')
  await click('Cancel')
  await page.reload()
  await revisit()
  await select.selectOption('merge_skip')
  await paste(area, 'A=ignored')
  await preview()
  assert.ok(await apply.isDisabled())
  await area.fill('A=ignored\nB=synthetic')
  assert.equal(await apply.count(), 0)
  await preview()
  await commit()
  await open()
  await page.evaluate(() => {
    const original = window.fetch
    window.fetch = async (...args) => {
      window.fetch = original
      const res = await original(...args)
      const data = await res.json()
      await new Promise(resolve => { window.releaseImport = resolve })
      return Response.json(data)
    }
  })
  await area.fill('OLD=synthetic')
  await click('Preview')
  await page.waitForFunction(() => !!window.releaseImport)
  await area.fill('NEW=synthetic')
  await preview()
  await page.evaluate(() => window.releaseImport())
  await dialog.locator('td').getByText('NEW').waitFor()
  assert.equal(await dialog.getByText('OLD').count(), 0)
  await page.evaluate(async () => {
    const res = await fetch('/api/v1/collections/1/variables', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'EXTRA', value: '' }),
    })
    if (!res.ok) {
      throw new Error('Concurrent write failed')
    }
  })
  await apply.click()
  await dialog.getByText(/Collection changed/).waitFor()
  assert.ok(await area.inputValue() === 'NEW=synthetic')
  await preview()
  await page.evaluate(() => {
    const original = window.fetch
    window.applyAttempts = 0
    window.fetch = async (...args) => {
      const response = await original(...args)
      if (String(args[0]).endsWith('/import/apply') && response.ok) {
        window.applyAttempts++
        throw new TypeError('Lost response')
      }
      return response
    }
    window.restoreFetch = () => { window.fetch = original }
  })
  await apply.click()
  await page.getByText(/Import outcome unknown/).waitFor()
  await page.getByText('NEW', { exact: true }).first().waitFor()
  assert.equal(await page.evaluate(() => window.applyAttempts), 1)
  await page.evaluate(() => window.restoreFetch())
  await open()
  await area.fill('TEMP=synthetic')
  await preview()
  await click('Cancel')
  await open()
  assert.equal(await area.inputValue(), '')
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await dialog.waitFor({ state: 'hidden' })
  await open()
  await area.fill('TEMP=synthetic')
  await preview()
  await page.evaluate(() => fetch('/api/v1/auth/logout', { method: 'POST' }).then(r => r.status))
  await apply.click()
  await dialog.waitFor({ state: 'hidden' })
  await signIn()
  await revisit()
  await select.selectOption('replace_all')
  await preview()
  assert.ok(await apply.isDisabled())
  await dialog.getByLabel(/delete 4 missing keys/).check()
  await commit()
  await page.reload()
  await click('Group')
  await page.getByRole('button', { name: /^Dev/ }).click()
  assert.deepEqual(await page.evaluate(async () => [localStorage.length, Object.keys(sessionStorage),
    JSON.parse(sessionStorage.getItem('envshelf.selection.1')), (await indexedDB.databases()).length]), [0, ['envshelf.selection.1'], [1, 1], 0])
}
