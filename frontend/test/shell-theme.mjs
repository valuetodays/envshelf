import { assertTableColumns } from './table-layout.mjs'
import { assertProjectToolbar } from './workspace.mjs'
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
    for (const [key, value, remark] of [['APP_ENV', 'development', 'Environment'], ['DB_HOST', 'localhost', 'Database'], ['LONG_VALUE', 'synthetic-'.repeat(20), 'Long value'], ['MULTILINE', 'line one\nline two', 'Multiline'], ['CR_EXPORT', 'line one\rline two', 'Incompatible export fixture']]) {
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
    assert.equal(await button('Projects').getAttribute('aria-current'), 'page')
    const requests = []
    const track = req => {
      if (new URL(req.url()).pathname.startsWith('/api/')) {
        requests.push(new URL(req.url()).pathname)
      }
    }
    page.on('request', track)
    await assertProjectToolbar(page)
    await snapshot('collections-dark')
    await button('Switch to light theme').click()
    await expectTheme('light')
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.deepEqual(requests, [], 'Theme change must not fetch business data')
    await assertProjectToolbar(page)
    await snapshot('collections-light')
    await assertTableColumns(page.locator('.workspace table.data-table'), ['', 'Key', 'Value', 'Remark'], 4)
    const accent = page.getByRole('combobox', { name: 'Accent color' })
    const github = page.getByRole('link', { name: 'GitHub' })
    assert.equal(await github.getAttribute('href'), 'https://github.com/valuetodays/envshelf')
    assert.equal(await github.getAttribute('target'), '_blank')
    assert.match(await github.getAttribute('rel'), /noopener/)
    for (const mode of ['light', 'dark']) {
      if (mode === 'dark') {
        await button('Switch to dark theme').click()
      }
      for (const color of ['emerald', 'blue', 'lavender', 'amber', 'slate', 'rose']) {
        await accent.selectOption(color)
        assert.equal(await page.locator('html').getAttribute('data-accent'), color)
        const contrast = await page.evaluate(() => {
          const styles = getComputedStyle(document.documentElement)
          const lum = key => {
            const hex = styles.getPropertyValue(key).trim()
            return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
              .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
              .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
          }
          const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
          return [ratio(lum('--primary'), lum('--on-primary')), ratio(lum('--accent'), lum('--hover'))]
        })
        assert.ok(contrast.every(value => value >= 4.5), mode + ' ' + color + ' contrast ' + contrast)
        await snapshot('accent-' + mode + '-' + color)
      }
    }
    assert.deepEqual(requests, [], 'Color/mode selection must not refetch data')
    await button('Switch to light theme').click()
    await accent.selectOption('blue')
    page.off('request', track)
    await page.reload()
    await page.locator('.workspace tbody tr').nth(3).waitFor()
    assert.equal(await accent.inputValue(), 'blue')
    await accent.selectOption('emerald')
    await button('Compare').click()
    const comparison = page.locator('.compare-table')
    await comparison.locator('tbody tr').first().waitFor()
    assert.equal(await comparison.locator('thead th').count(), 4)
    const comparisonHeaders = await comparison.locator('thead th').allTextContents()
    assert.deepEqual(comparisonHeaders.slice(1, -1).sort(), ['browser-collection', 'browser-collection-2'])
    await assertTableColumns(comparison, comparisonHeaders)
    assert.ok(await comparison.getByText('Missing', { exact: true }).count() > 0)
    await snapshot('comparison-light')
    await button('Switch to dark theme').click()
    await expectTheme('dark')
    await snapshot('comparison-dark')
    await page.setViewportSize({ width: 390, height: 844 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await snapshot('comparison-dark-390')
    await page.setViewportSize({ width: 1440, height: 900 })
    await button('Switch to light theme').click()
    await expectTheme('light')
    await page.getByRole('button', { name: /^browser-collection\s+\d+$/ }).click()
    await page.locator('.workspace tbody tr').nth(3).waitFor()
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
    // Use a non-mutating preview on the synthetic, populated fixture.
    const beforeCount = await page.locator('.workspace tbody tr').count()
    const longKey = 'SYNTHETIC_' + 'K'.repeat(118)
    const importDialog = page.locator('dialog.import-dialog[open]')
    const sizes = [{ width: 1920, height: 1080 }, { width: 1440, height: 900 },
      { width: 1280, height: 720 }, { width: 390, height: 844 }]
    const geometry = []
    async function measureImport(theme) {
      for (const viewport of sizes) {
        await page.setViewportSize(viewport)
        const dimensions = await importDialog.evaluate(el => {
          const bounds = el.getBoundingClientRect()
          const controls = [...el.querySelectorAll('.import-footer button')].map(button => {
            const r = button.getBoundingClientRect()
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
          })
          const body = el.querySelector('.import-body')
          return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
            horizontalOverflow: el.scrollWidth > el.clientWidth || body.scrollWidth > body.clientWidth,
            controls }
        })
        assert.ok(dimensions.x >= 0 && dimensions.y >= 0)
        assert.ok(dimensions.x + dimensions.width <= viewport.width + 1)
        assert.ok(dimensions.y + dimensions.height <= viewport.height + 1)
        assert.equal(dimensions.horizontalOverflow, false)
        assert.ok(dimensions.width >= Math.min(820, viewport.width * .9), 'Import dialog should use available width')
        assert.equal(dimensions.controls.length, 3)
        for (const control of dimensions.controls) {
          assert.ok(control.left >= dimensions.x && control.right <= dimensions.x + dimensions.width)
          assert.ok(control.top >= dimensions.y && control.bottom <= dimensions.y + dimensions.height)
        }
        geometry.push({ theme, viewport, width: dimensions.width, height: dimensions.height })
        if (viewport.width === 1440 || viewport.width === 390) {
          await snapshot('import-preview-' + theme + '-' + viewport.width)
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 })
    }
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        await button('Switch to dark theme').click()
      }
      await expectTheme(theme)
      await button('Import dotenv').click()
      const area = importDialog.locator('textarea')
      await area.fill(longKey + '=synthetic-one\n' + longKey + '=synthetic-two')
      const rejected = page.waitForResponse('**/import/preview')
      await button('Preview').click()
      assert.equal((await rejected).status(), 422)
      const diagnostics = importDialog.getByRole('region', { name: 'Import diagnostics' })
      await diagnostics.getByText('DUPLICATE_KEY', { exact: true }).waitFor()
      await diagnostics.getByText('First defined on line 1', { exact: true }).waitFor()
      assert.ok(!(await diagnostics.innerText()).includes('synthetic-two'))
      assert.equal(await button('Apply import').count(), 0)
      await assertTableColumns(diagnostics.locator('table.data-table'), ['Line', 'Diagnostic', 'Key'])
      await snapshot('import-diagnostics-' + theme)
      await importDialog.locator('select').selectOption('replace_all')
      await area.fill('APP_ENV=synthetic-new\n' + longKey + '=synthetic-added')
      const preview = page.waitForResponse('**/import/preview')
      await button('Preview').click()
      assert.equal((await preview).status(), 200)
      await button('Apply import').waitFor()
      for (const [key, expected] of Object.entries({ beforeCount, afterCount: 2, added: 1, updated: 1,
        deleted: beforeCount - 1, retained: 0, unchanged: 0, skipped: 0 })) {
        assert.equal(await importDialog.locator('[data-count="' + key + '"] dd').innerText(), String(expected))
      }
      assert.ok(await button('Apply import').isDisabled())
      const confirmation = importDialog.getByRole('checkbox')
      await confirmation.check()
      assert.ok(await button('Apply import').isEnabled())
      await confirmation.uncheck()
      assert.ok(!(await importDialog.locator('section').innerText()).includes('synthetic-added'))
      await assertTableColumns(importDialog.locator('.result-scroll table.data-table'), ['Key', 'Action'])
      await measureImport(theme)
      await button('Cancel').click()
      await importDialog.waitFor({ state: 'hidden' })
      assert.equal(await page.locator('.workspace tbody tr').count(), beforeCount)
      const exportFailure = page.waitForResponse(r => r.url().endsWith('/export'))
      await button('Copy all').click()
      await page.locator('dialog[open]').getByRole('button', { name: 'Copy all', exact: true }).click()
      assert.equal((await exportFailure).status(), 422)
      const exportDiagnostics = page.getByRole('region', { name: 'Export diagnostics' })
      await exportDiagnostics.locator('li').filter({ hasText: 'CR_EXPORT: CR' }).waitFor()
      assert.ok(!(await exportDiagnostics.innerText()).includes('line one'))
      await snapshot('export-diagnostics-' + theme)
    }
    console.log('Phase 06 import preview counts, diagnostics, confirmation and responsive footer PASS ' + JSON.stringify(geometry))
    await button('Switch to light theme').click()
    await expectTheme('light')
    await button('Settings').click()
    const settingsNav = page.getByRole('navigation', { name: 'Settings navigation' })
    const settingsViews = [
      { id: 'users', label: 'Users', root: '.users-settings', ready: '.users-table tbody tr', path: '/api/v1/users' },
      { id: 'tokens', label: 'Access Tokens', root: '.token-management', ready: '.tokens-table tbody tr', path: '/api/v1/tokens' },
      { id: 'security', label: 'Security', root: '.security-settings', ready: '.security-settings form', path: '/api/v1/settings/security/ip-whitelist' },
      { id: 'activity', label: 'Activity Log', root: '.activity-log', ready: '.activity-log tbody tr', path: '/api/v1/activity' },
      { id: 'account', label: 'My account', root: '.account-settings', ready: '.account-settings h1', path: '/api/v1/auth/me' },
    ]
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        await button('Switch to dark theme').click()
        await expectTheme('dark')
      }
      for (const view of settingsViews) {
        const navButton = settingsNav.getByRole('button', { name: view.label, exact: true })
        await page.waitForLoadState('networkidle')
        requests.length = 0
        page.on('request', track)
        await navButton.click()
        await page.locator(view.ready).first().waitFor()
        await page.waitForLoadState('networkidle')
        page.off('request', track)
        assert.equal(await navButton.getAttribute('aria-current'), 'page')
        assert.equal(await page.locator('.settings-content').getAttribute('data-settings-page'), view.id)
        for (const other of settingsViews.filter(item => item.id !== view.id)) {
          assert.equal(await page.locator(other.root).count(), 0, 'Inactive settings must not mount')
          if (other.id !== 'account') {
            assert.ok(!requests.includes(other.path), 'Inactive settings must not fetch')
          }
        }
        for (const viewport of [{ width: 1920, height: 1080 }, { width: 1440, height: 900 },
          { width: 1280, height: 720 }, { width: 390, height: 844 }]) {
          await page.setViewportSize(viewport)
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          assert.ok(await page.locator('.settings-content').evaluate(el => el.clientWidth > 0 && el.clientHeight > 0))
          if (view.id === 'users') {
            await assertTableColumns(page.locator('.users-table'), ['Username', 'Status', 'Protection', 'Actions'])
          }
          if (view.id === 'tokens') {
            await assertTableColumns(page.locator('.tokens-table'), ['Name', 'Status', 'Environments', 'Revision', 'Expires (UTC)', 'IP Whitelist', 'Actions'])
          }
          if (view.id === 'activity') {
            await assertTableColumns(page.locator('.activity-log table.data-table'), ['Time (UTC)', 'Actor', 'Action', 'Target', 'Source IP', 'Outcome', 'Details'])
          }
          if (viewport.width === 1440 || (viewport.width === 390 && ['activity', 'users', 'tokens'].includes(view.id))) {
            await snapshot('settings-' + view.id + '-' + theme + '-' + viewport.width)
          }
        }
        await page.setViewportSize({ width: 1440, height: 900 })
      }
    }
    console.log('Independent settings views, request isolation, both themes and responsive geometry PASS')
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
        if (name === k || name === 'envshelf.accent') {
          throw new DOMException('Blocked', 'SecurityError')
        }
        return get.call(this, name)
      }
      Storage.prototype.setItem = function (name, value) {
        if (name === k || name === 'envshelf.accent') {
          throw new DOMException('Blocked', 'SecurityError')
        }
        return set.call(this, name, value)
      }
    }, key)
    await blocked.goto(origin)
    await blocked.getByRole('button', { name: 'Switch to dark theme', exact: true }).click()
    await blocked.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
    await blocked.getByRole('combobox', { name: 'Accent color' }).selectOption('rose')
    await blocked.waitForFunction(() => document.documentElement.dataset.accent === 'rose')
    await blocked.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
  } finally {
    await blocked.close()
  }
  console.log('Phase 06 shell/theme: OS preference, persistence, no refetch, responsive shell, storage denial PASS')
}
