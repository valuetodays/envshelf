import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

// Capture only the unchanged Phase 05 application. A separate candidate run
// will use the same fixtures and metrics after the new UI is implemented.
const baseline = 'd86cca2e45c684b8cc13327593ac836ce4616b4b'
// Compare immutable tree/blob IDs so a shallow CI checkout is sufficient.
for (const [path, sha] of Object.entries({
  backend: '5462119f6c190d2aa0d2d98bb3a3990667e73b1f',
  'frontend/src': 'c0b882c297ef58f2d50abd633930d4272e34ce47',
  'frontend/index.html': '6c49ef912c30723c9f818eb9cb697a13edbe36c6',
  'frontend/package.json': '2735d0c0345a5459f611612235302f90a5cce5b8',
  'frontend/package-lock.json': '1e8f4511ff2d06bf46f0104583b7a75d6a0c5e80',
  'go.mod': 'b1263d9d601da0a7dd5f0a9071fb5f5594d4c7cd',
  'go.sum': 'b0d21e37b7f997a73d2ad769333e6e00d47ffd0b',
})) {
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD:' + path],
    { encoding: 'utf8' }).trim(), sha, 'Baseline source differs: ' + path)
}
execFileSync('git', ['diff', '--exit-code', 'HEAD', '--',
  '../backend', '../go.mod', '../go.sum', 'src', 'index.html', 'package.json', 'package-lock.json'],
  { stdio: 'inherit' })
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const out = resolve('../local-reports/phase06-baseline')
await mkdir(out, { recursive: true })
const started = Date.now()
console.log('[START] ' + new Date(started).toISOString())
const report = { baseline, revision, started: new Date(started).toISOString(),
  platform: process.platform, snapshots: [], revealGeometry: [], status: 'FAIL' }
const desktop = { width: 1440, height: 900 }
const sizes = [{ width: 1920, height: 1080 }, desktop,
  { width: 1280, height: 720 }, { width: 390, height: 844 }]
const pair = [desktop, sizes[3]]
const socket = createServer()
socket.listen(0, '127.0.0.1')
await once(socket, 'listening')
const address = '127.0.0.1:' + socket.address().port
socket.close()
await once(socket, 'close')
const origin = 'http://' + address
const dir = await mkdtemp(join(tmpdir(), 'envshelf-phase06-'))
const password = 'Aa1!' + randomBytes(18).toString('hex')
const env = { ...process.env, ENVSHELF_DATA_DIR: dir,
  ENVSHELF_MASTER_KEY: randomBytes(32).toString('base64'),
  ENVSHELF_LISTEN_ADDR: address, ENVSHELF_ORIGIN: '',
  ENVSHELF_USERNAME: 'baseline-owner', ENVSHELF_PASSWORD: password }
delete env.ENVSHELF_MASTER_KEY_FILE
const binary = resolve('../bin/envshelf' + (process.platform === 'win32' ? '.exe' : ''))
let server
let ended
let browser
try {
  server = spawn(binary, ['serve'], { env, windowsHide: true, stdio: 'ignore' })
  ended = once(server, 'exit')
  // Await the actual health endpoint with a bounded deadline.
  let healthy = false
  const deadline = Date.now() + 20000
  while (!healthy && Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error('Baseline server exited')
    }
    try {
      const res = await fetch(origin + '/healthz', { signal: AbortSignal.timeout(1000) })
      healthy = res.ok && (await res.json()).status === 'ok'
    } catch {
      // Startup is still in progress.
    }
    if (!healthy) {
      await new Promise(resolve => setTimeout(resolve, 150))
    }
  }
  assert.ok(healthy, 'Baseline server did not become ready')
  browser = await chromium.launch({ channel: 'chrome' })
  report.browser = browser.version()
  const page = await browser.newPage({ viewport: desktop, deviceScaleFactor: 1,
    colorScheme: 'light', locale: 'en-US', timezoneId: 'UTC', reducedMotion: 'reduce' })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', error => errors.push(error.name))
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const click = (name, root) => button(name, root).click()

  async function api(path, body) {
    return page.evaluate(async ({ path, body }) => {
      const response = await fetch('/api/v1/' + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) {
        throw new Error('Synthetic fixture setup failed: ' + response.status)
      }
      return response.json()
    }, { path, body })
  }

  async function settle() {
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
  }

  async function snapshot(name, target, viewports = pair) {
    for (const viewport of viewports) {
      await page.setViewportSize(viewport)
      await page.evaluate(() => window.scrollTo(0, 0))
      await target.scrollIntoViewIfNeeded()
      await settle()
      const file = name + '-' + viewport.width + 'x' + viewport.height + '.png'
      const metrics = await target.evaluate(el => {
        const rect = el.getBoundingClientRect()
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height,
          scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
          pageWidth: document.documentElement.scrollWidth,
          pageHeight: document.documentElement.scrollHeight,
          viewportWidth: innerWidth, viewportHeight: innerHeight,
          font: getComputedStyle(document.body).fontFamily }
      })
      await page.screenshot({ path: join(out, file), animations: 'disabled',
        mask: [page.locator('input[type=password]'),
          page.locator('[data-testid="token-secret-dialog"] textarea')] })
      report.snapshots.push({ name, file, viewport, metrics })
    }
    await page.setViewportSize(desktop)
    await page.evaluate(() => window.scrollTo(0, 0))
  }

  await page.goto(origin)
  await button('Sign in').waitFor()
  await page.getByText('Connected', { exact: true }).waitFor()
  await snapshot('01-login', page.locator('main'))
  await page.getByLabel('Username', { exact: true }).fill('baseline-owner')
  await page.locator('main input[type=password]').fill(password)
  await click('Sign in')
  await page.getByText('Welcome, baseline-owner', { exact: true }).waitFor()
  await page.getByText('Create your first folder to get started.').waitFor()
  await snapshot('02-empty-library', page.locator('main'))

  const folder = await api('folders', { name: 'Backend' })
  const collection = await api('folders/' + folder.id + '/collections', { name: 'backend-dev' })
  await api('folders/' + folder.id + '/collections', { name: 'backend-prod' })
  await api('folders', { name: 'Frontend' })
  for (const [key, value, remark] of [
    ['APP_ENV', 'development', 'Environment'],
    ['DB_HOST', 'localhost', 'Database'],
    ['EMPTY_VALUE', '', 'Empty value'],
    ['LONG_VALUE', 'synthetic-'.repeat(20), 'Long value'],
    ['MULTILINE', 'synthetic first line\nsecond line\nthird line', 'Multiline value'],
  ]) {
    await api('collections/' + collection.id + '/variables', { key, value, remark })
  }
  await page.reload()
  await click('Backend')
  await page.getByRole('button', { name: /^backend-dev/ }).click()
  const workspace = page.locator('.workspace')
  const rows = workspace.locator('tbody tr')
  await rows.nth(4).waitFor()
  assert.equal(await rows.count(), 5)
  const masked = workspace.locator('tbody td:nth-child(3) code')
  assert.deepEqual(await masked.allTextContents(), Array(5).fill('••••••••'))
  await snapshot('03-collections', page.locator('main'), sizes)

  // Measure, do not assert layout stability on the old application.
  // No screenshot is taken with revealed values.
  for (const viewport of sizes) {
    await page.setViewportSize(viewport)
    for (const key of ['EMPTY_VALUE', 'LONG_VALUE', 'MULTILINE']) {
      const row = rows.filter({ has: page.getByRole('checkbox', { name: key, exact: true }) })
      await row.scrollIntoViewIfNeeded()
      const geometry = async () => {
        await settle()
        return row.evaluate(el => {
          const rect = node => {
            const r = node.getBoundingClientRect()
            return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }
          }
          return { row: rect(el), cells: [...el.cells].map(rect),
            eye: rect(el.querySelector('[aria-label=Reveal], [aria-label=Hide]')),
            table: rect(el.closest('table')), shell: rect(document.querySelector('main')) }
        })
      }
      const before = await geometry()
      await click('Reveal', row)
      await button('Hide', row).waitFor()
      const revealed = await geometry()
      await click('Hide', row)
      await button('Reveal', row).waitFor()
      const hidden = await geometry()
      report.revealGeometry.push({ key, viewport, before, revealed, hidden })
    }
  }
  await page.setViewportSize(desktop)
  assert.deepEqual(await masked.allTextContents(), Array(5).fill('••••••••'))

  await click('Add variable', workspace)
  const dialog = page.locator('dialog[open]')
  await dialog.waitFor()
  await snapshot('04-add-variable', dialog)
  await click('Cancel', dialog)
  await click('Import dotenv', workspace)
  await dialog.locator('textarea').fill('APP_ENV=staging\nAPP_PORT=8080')
  const preview = page.waitForResponse('**/import/preview')
  await click('Preview', dialog)
  assert.equal((await preview).status(), 200)
  await button('Apply import', dialog).waitFor()
  await snapshot('05-import-preview', dialog)
  await click('Cancel', dialog)

  await click('Settings')
  await page.getByText('Protected', { exact: true }).waitFor()
  const token = page.locator('.token-management')
  const security = page.locator('.security-settings')
  const activity = page.locator('.activity-log')
  await security.locator('form').waitFor()
  await activity.locator('tbody tr').first().waitFor()
  await snapshot('06-users', page.getByRole('heading', { name: 'Users', exact: true }), sizes)
  await click('Create token', token)
  await dialog.getByLabel('Token name').fill('baseline-token')
  await dialog.getByRole('checkbox', { name: 'backend-dev', exact: true }).check()
  await snapshot('07-token-editor', dialog)
  await click('Create token', dialog)
  await page.locator('[data-testid="token-secret-dialog"][open]').waitFor()
  await click('I saved it', dialog)
  await dialog.waitFor({ state: 'hidden' })
  await token.getByText('baseline-token', { exact: true }).waitFor()
  await snapshot('08-access-tokens', token)
  await click('View', token)
  await dialog.getByText('ID', { exact: true }).waitFor()
  await snapshot('09-token-details', dialog)
  // The details dialog uses Cancel as its close action.
  await click('Cancel', dialog)
  await snapshot('10-security', security)
  await snapshot('11-activity-log', activity, sizes)
  await click('My account')
  await button('Change username').waitFor()
  await snapshot('12-account', page.locator('main'))
  await click('Change password')
  await dialog.locator('#password-rules').waitFor()
  await snapshot('13-password-dialog', dialog)
  await click('Cancel', dialog)
  assert.deepEqual(errors, [])
  assert.equal(report.revealGeometry.length, 12)
  assert.equal(report.snapshots.length, 32)
  report.status = 'PASS'
} finally {
  try {
    await browser?.close()
  } finally {
    if (server && server.exitCode === null && server.signalCode === null) {
      server.kill()
      await ended
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
    report.finished = new Date().toISOString()
    report.elapsedMs = Date.now() - started
    await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    console.log('[' + report.status + '] ' + report.snapshots.length + ' screenshots, ' +
      report.revealGeometry.length + ' geometry samples')
    console.log('[END] ' + report.finished + ' Elapsed: ' + report.elapsedMs + 'ms')
  }
}
