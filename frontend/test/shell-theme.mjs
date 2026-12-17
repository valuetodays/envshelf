import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'

export async function shellTheme(browser, origin, password, lan) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })
  const errors = []
  page.on('pageerror', error => errors.push(error.name))
  const key = 'envshelf.theme'
  const capture = !lan && process.platform === 'linux'
  const out = resolve('../local-reports/phase06-shell')
  const button = name => page.getByRole('button', { name, exact: true })
  async function expectTheme(expected) {
    await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, expected)
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), expected)
  }
  async function snapshot(name) {
    if (capture) {
      await mkdir(out, { recursive: true })
      await page.screenshot({ path: join(out, name + '.png'), animations: 'disabled',
        mask: [page.locator('input[type=password]'), page.locator('[data-testid="token-secret-dialog"] textarea')] })
    }
  }
  try {
    await page.goto(origin)
    await button('Sign in').waitFor()
    await page.getByText('Connected', { exact: true }).waitFor()
    await expectTheme('dark')
    assert.equal(await page.evaluate(() => localStorage.length), 0)
    await snapshot('login-dark')
    await page.emulateMedia({ colorScheme: 'light' })
    await expectTheme('light')
    await snapshot('login-light')
    await page.getByLabel('Username', { exact: true }).fill('owner')
    await button('Switch to dark theme').click()
    await expectTheme('dark')
    assert.equal(await page.getByLabel('Username', { exact: true }).inputValue(), 'owner')
    assert.deepEqual(await page.evaluate(k => [Object.keys(localStorage), localStorage.getItem(k), sessionStorage.length], key), [[key], 'dark', 0])
    await page.reload()
    await button('Sign in').waitFor()
    await expectTheme('dark')
    await page.getByLabel('Username', { exact: true }).fill('owner')
    await page.locator('main input[type=password]').fill(password)
    await button('Sign in').click()
    await page.getByTestId('signed-in-user').waitFor()
    assert.equal(await page.getByTestId('signed-in-user').innerText(), 'owner')
    await page.locator('.workspace aside button').first().waitFor()
    await page.getByText('Connected', { exact: true }).waitFor()
    await page.waitForLoadState('networkidle')
    // Use synthetic populated collection for useful light/dark screenshots.
    await page.getByRole('button', { name: 'Token E2E', exact: true }).click()
    await page.getByRole('button', { name: /^browser-collection\s+\d+$/ }).click()
    const collectionId = await page.evaluate(async () => {
      const folders = await (await fetch('/api/v1/folders')).json()
      const folder = folders.find(f => f.name === 'Token E2E')
      const collections = await (await fetch('/api/v1/folders/' + folder.id + '/collections')).json()
      return collections.find(c => c.name === 'browser-collection').id
    })
    for (const [key, value, remark] of [['APP_ENV', 'development', 'Environment'], ['DB_HOST', 'localhost', 'Database'], ['LONG_VALUE', 'synthetic-'.repeat(20), 'Long value'], ['MULTILINE', 'line one\nline two', 'Multiline']]) {
      const status = await page.evaluate(async ({ collectionId, key, value, remark }) => {
        const response = await fetch('/api/v1/collections/' + collectionId + '/variables', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, value, remark }),
        })
        return response.status
      }, { collectionId, key, value, remark })
      assert.equal(status, 200, 'Create variable HTTP contract')
    }
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await page.locator('.workspace tbody tr').nth(3).waitFor()
    await page.waitForLoadState('networkidle')
    assert.equal(await button('Collections').getAttribute('aria-current'), 'page')
    const requests = []
    const track = req => {
      if (new URL(req.url()).pathname.startsWith('/api/')) {
        requests.push(new URL(req.url()).pathname)
      }
    }
    page.on('request', track)
    await snapshot('collections-dark')
    await button('Switch to light theme').click()
    await expectTheme('light')
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.deepEqual(requests, [], 'Theme change must not fetch business data')
    await snapshot('collections-light')
    page.off('request', track)
    for (const viewport of [{ width: 1920, height: 1080 }, { width: 1440, height: 900 },
      { width: 1280, height: 720 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (viewport.width >= 1280) {
        const size = await page.locator('main').evaluate(el => ({ w: el.clientWidth, h: el.clientHeight }))
        assert.deepEqual(size, { w: viewport.width, h: viewport.height })
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await button('Settings').click()
    await page.locator('.security-settings form').waitFor()
    await page.locator('.activity-log tbody tr').first().waitFor()
    await snapshot('settings-light')
    await button('Switch to dark theme').click()
    await expectTheme('dark')
    await snapshot('settings-dark')
    await button('Sign out').click()
    await button('Sign in').waitFor({ timeout: 20000 })
    await expectTheme('dark')
    await page.reload()
    await button('Sign in').waitFor()
    await expectTheme('dark')
    assert.equal(await page.evaluate(k => localStorage.getItem(k), key), 'dark')
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
  const blocked = await browser.newPage({ colorScheme: 'light' })
  try {
    await blocked.addInitScript(k => {
      const get = Storage.prototype.getItem
      const set = Storage.prototype.setItem
      Storage.prototype.getItem = function (name) {
        if (name === k) {
          throw new DOMException('Blocked', 'SecurityError')
        }
        return get.call(this, name)
      }
      Storage.prototype.setItem = function (name, value) {
        if (name === k) {
          throw new DOMException('Blocked', 'SecurityError')
        }
        return set.call(this, name, value)
      }
    }, key)
    await blocked.goto(origin)
    await blocked.getByRole('button', { name: 'Switch to dark theme', exact: true }).click()
    await blocked.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
    await blocked.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
  } finally {
    await blocked.close()
  }
  console.log('Phase 06 shell/theme: OS preference, persistence, no refetch, responsive shell, storage denial PASS')
}
