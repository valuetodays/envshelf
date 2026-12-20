import { assertSettingsTable } from './table-layout.mjs'
import { workspace } from './workspace.mjs'
import { shellTheme } from './shell-theme.mjs'
import { accessTokens } from './access-tokens.mjs'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createProxy, request } from 'node:http'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const binary = resolve('../bin/envshelf' + (process.platform === 'win32' ? '.exe' : ''))
const port = createServer()
port.listen(0, '127.0.0.1')
await once(port, 'listening')
const address = '127.0.0.1:' + port.address().port
const lan = process.argv.includes('--lan')
const origin = lan ? 'http://192.168.180.200:18080' : 'http://' + address
port.close()
await once(port, 'close')
const data = await mkdtemp(join(tmpdir(), 'envshelf-ui-'))
const password = 'Aa1' + randomBytes(18).toString('hex')
const changed = ' Aa1!#$%&*+=中文🔐e\u0301' + randomBytes(18).toString('hex') + ' '
const env = {
  ...process.env,
  ENVSHELF_DATA_DIR: data,
  ENVSHELF_MASTER_KEY: randomBytes(32).toString('base64'),
  ENVSHELF_LISTEN_ADDR: address,
  ENVSHELF_ORIGIN: lan ? origin : '',
  ENVSHELF_USERNAME: 'first',
  ENVSHELF_PASSWORD: password,
}
delete env.ENVSHELF_MASTER_KEY_FILE
let server = spawn(binary, ['serve'], { env, windowsHide: true })
let ended = once(server, 'exit')
let stderr = ''
server.stderr.on('data', chunk => { stderr += chunk })
async function restart() {
  server.kill()
  await ended
  server = spawn(binary, ['serve'], { env, windowsHide: true })
  ended = once(server, 'exit')
  server.stderr.on('data', chunk => { stderr += chunk })
  await Promise.race([once(server.stdout, 'data'), ended.then(() => assert.fail('Restart failed'))])
}
let browser
let proxy
try {
  await Promise.race([once(server.stdout, 'data'), ended.then(() => assert.fail('Startup failed'))])
  const options = { channel: 'chrome' }
  if (lan) {
    // Route only the test origin to the private listener. Keep Chrome's Host and Origin intact.
    proxy = createProxy((req, res) => {
      if (!req.url.startsWith(origin + '/')) {
        res.writeHead(403).end()
        return
      }
      const upstream = request('http://' + address + req.url.slice(origin.length),
        { method: req.method, headers: req.headers }, response => {
          res.writeHead(response.statusCode, response.headers)
          response.pipe(res)
        })
      upstream.on('error', () => res.destroy())
      req.pipe(upstream)
    })
    proxy.listen(0, '127.0.0.1')
    await once(proxy, 'listening')
    options.proxy = { server: 'http://127.0.0.1:' + proxy.address().port }
  }
  browser = await chromium.launch(options)
  console.log('Chrome version ' + browser.version())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.name))
  page.setDefaultTimeout(6000)
  const button = (name, root = page.locator('main')) => root.getByRole('button', { name, exact: true })
  const click = (name, root) => button(name, root).click()
  const visible = text => page.getByText(text, { exact: true }).first().waitFor()
  const dialog = page.getByRole('dialog')
  async function submit(name, values = []) {
    const inputs = dialog.locator('input:not([readonly])')
    for (const [i, value] of values.entries()) {
      await inputs.nth(i).fill(value)
    }
    await click(name, dialog)
    await dialog.waitFor({ state: 'hidden' })
  }
  const newPassword = dialog.locator('input[autocomplete=new-password]')
  async function paste(input, value) {
    // Exercise Chrome's keyboard clipboard path even on insecure LAN origins.
    await input.evaluate(element => {
      const source = document.createElement('textarea')
      source.id = 'synthetic-copy-source'
      const form = element.closest('form')
      ;(form ?? document.body).append(source)
    })
    const source = page.locator('#synthetic-copy-source')
    await source.fill(value)
    await source.selectText()
    await page.keyboard.press('ControlOrMeta+c')
    await source.evaluate(element => element.remove())
    await input.focus()
    await input.press('ControlOrMeta+a')
    await input.press('ControlOrMeta+v')
  }
  async function checkRules() {
    await visible('Required')
    await visible('Recommended (optional)')
    assert.equal(await newPassword.getAttribute('type'), 'password')
    const mandatory = dialog.locator('#password-rules li')
    const optional = dialog.locator('#password-rules > div')
    assert.equal(await mandatory.count(), 7)
    for (const [value, reason] of [
      ['Aa1' + 'a'.repeat(8), '12–72'],
      ['Aa1' + 'a'.repeat(70), '12–72'],
      ['Aa1x' + '🔐'.repeat(17) + 'x', '72 UTF-8'],
      ['abcdefghi12Ä', 'uppercase'],
      ['ABCDEFGHI12ä', 'lowercase'],
      ['Abcdefghijk１', 'digit'],
      ['Abcdefghij1\t', 'control'],
      [' '.repeat(12), 'non-whitespace'],
    ]) {
      await newPassword.fill(value)
      const failing = mandatory.filter({ hasText: reason })
      assert.equal(await failing.locator('[aria-label=Unmet]').count(), 1, reason)
    }
    await newPassword.fill('Aa1' + 'x'.repeat(69))
    assert.equal(await mandatory.locator('[aria-label=Met]').count(), 7)
    assert.equal(await optional.locator('[aria-label=Unmet]').count(), 1)
    await paste(newPassword, 'Aa1x' + '🔐'.repeat(17))
    assert.equal(await mandatory.locator('[aria-label=Met]').count(), 7)
    assert.equal(await optional.locator('[aria-label=Met]').count(), 1)
    await newPassword.fill('')
    await paste(newPassword, changed + '\n')
    await dialog.getByRole('alert').filter({ hasText: 'control characters' }).waitFor()
    assert.equal(await newPassword.inputValue(), '')
    await paste(newPassword, changed)
    assert.ok(await newPassword.inputValue() === changed, 'Password paste altered input')
    assert.equal(await mandatory.locator('[aria-label=Met]').count(), 7)
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
  }
  async function renameSelf(before, after, secret) {
    const identity = dialog.getByLabel('Current username', { exact: true })
    await click('Change username')
    assert.equal(await identity.inputValue(), before)
    assert.equal(await identity.isEditable(), false)
    await submit('Change username', [secret, after])
    await click('Change username')
    assert.equal(await identity.inputValue(), after)
    assert.equal(await identity.isEditable(), false)
    await click('Cancel', dialog)
  }
  async function login(name, secret) {
    await page.getByLabel('Username', { exact: true }).fill(name)
    const input = page.locator('main input[type=password]')
    await paste(input, secret)
    assert.ok(await input.inputValue() === secret, 'Sign-in paste altered input')
    await input.press('Enter')
    await page.getByTestId('signed-in-user').waitFor()
    assert.equal(await page.getByTestId('signed-in-user').innerText(), name)
  }
  await page.goto(origin)
  await button('Sign in').waitFor()
  await visible('Connected')
  await click('Check again')
  await visible('Connected')
  await page.getByLabel('Username', { exact: true }).fill('first')
  await page.locator('main input[type=password]').fill('short')
  await click('Sign in')
  await visible('Incorrect username or password.')
  await login('first', password)
  await page.reload()
  await page.getByTestId('signed-in-user').waitFor()
  assert.equal(await page.getByTestId('signed-in-user').innerText(), 'first')
  await workspace(page, lan, paste, () => login('first', password), restart)
  await click('Settings')
  await visible('Protected')
  const protectedRow = page.locator('.users-table tbody tr').filter({ hasText: 'Protected' })
  assert.equal(await protectedRow.locator('button').count(), 0)
  await click('Add user')
  await checkRules()
  await dialog.locator('input').first().fill('invalid name')
  await newPassword.fill('abcdefghi12Ä')
  await click('Add user', dialog)
  await dialog.getByRole('alert').filter({ hasText: 'uppercase' }).waitFor()
  await newPassword.fill(password)
  await click('Add user', dialog)
  await dialog.getByRole('alert').filter({ hasText: 'Invalid username. Use 3–32' }).waitFor()
  await submit('Add user', ['second', password])
  await visible('second')
  await assertSettingsTable(page.locator('.users-table'), ['Username', 'Status', 'Protection', 'Actions'], page, 2)
  await click('Add user')
  await dialog.locator('input').first().fill('second')
  await dialog.locator('input').last().fill(password)
  await click('Add user', dialog)
  await visible('That username is already in use.')
  assert.equal(await dialog.locator('input[type=password]').inputValue(), '')
  await click('Cancel', dialog)
  const cookie = (await page.context().cookies())[0]
  assert.ok(cookie.httpOnly && cookie.sameSite === 'Strict' && !cookie.secure && cookie.path === '/')
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]), [0, 0, ''])
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  for (const action of ['Disable', 'Enable', 'Reset password', 'Rename']) {
    await click(action)
    if (action === 'Reset password') {
      await checkRules()
    }
    await submit(action, action === 'Rename' ? ['third'] : [])
  }
  await visible('third')
  // Wait for the actual logout response rather than treating a short DOM timeout as a
  // product failure while the HTTP request still has its full deadline.
  const logoutResponse = page.waitForResponse(response =>
    response.request().method() === 'POST' &&
    new URL(response.url()).pathname === '/api/v1/auth/logout',
  { timeout: 20000 })
  await click('Sign out')
  const logout = await logoutResponse
  assert.equal(logout.status(), 204, 'Logout HTTP status')
  await button('Sign in').waitFor({ timeout: 16000 })
  assert.equal((await page.context().cookies(origin)).length, 0)
  await login('third', changed)
  await click('Settings')
  await visible('Protected')
  assert.equal(await protectedRow.locator('button').count(), 0)
  await click('My account')
  await renameSelf('third', 'fourth', changed)
  await click('Change password')
  await checkRules()
  const current = dialog.locator('input[autocomplete=current-password]')
  await current.fill('wrong')
  const isPasswordResponse = response =>
    response.request().method() === 'PUT' &&
    new URL(response.url()).pathname === '/api/v1/auth/password'
  const [rejectedPassword] = await Promise.all([
    page.waitForResponse(isPasswordResponse, { timeout: 20000 }),
    click('Change password', dialog),
  ])
  assert.equal(rejectedPassword.status(), 401, 'Wrong-current-password HTTP status')
  await visible('Incorrect current password.')
  assert.equal(await current.inputValue(), '')
  assert.equal(await newPassword.inputValue(), '')
  await paste(current, changed)
  await paste(newPassword, password)
  assert.ok(await current.inputValue() === changed, 'Current password paste altered input')
  assert.ok(await newPassword.inputValue() === password, 'New password paste altered input')
  // Synchronize with the actual mutation, including the application's 15s
  // request deadline. A missing response or a non-204 response fails here,
  // without printing the request body or credentials.
  const [passwordResponse] = await Promise.all([
    page.waitForResponse(isPasswordResponse, { timeout: 20000 }),
    click('Change password', dialog),
  ])
  assert.equal(passwordResponse.status(), 204, 'Change-password HTTP status')
  await dialog.waitFor({ state: 'hidden', timeout: 16000 })
  await page.getByText('Password changed. Sign in again.', { exact: true }).waitFor({ timeout: 16000 })
  console.log('Account password change: rejected HTTP 401, accepted HTTP 204, dialog closed')
  assert.equal((await page.context().cookies(origin)).length, 0)
  await login('fourth', password)
  await page.context().clearCookies()
  await click('Settings')
  await visible('Your session ended. Sign in again or check that your account is enabled.')
  await page.setViewportSize({ width: 1200, height: 800 })
  await login('first', password)
  await click('Settings')
  await click('Delete')
  await page.keyboard.press('Escape')
  await visible('fourth')
  await click('Delete')
  await submit('Delete')
  await visible('Protected')
  assert.equal(await page.locator('.users-table tbody tr').count(), 1)
  await click('My account')
  await renameSelf('first', 'owner', password)
  await page.reload()
  await page.getByTestId('signed-in-user').waitFor()
  assert.equal(await page.getByTestId('signed-in-user').innerText(), 'owner')
  await accessTokens(page, lan, () => login('owner', password))
  await login('owner', password)
  await click('Settings')
  await click('Activity Log')
  const activity = page.locator('.activity-log')
  await activity.getByRole('heading', { name: 'Activity Log', exact: true }).waitFor()
  await activity.locator('tbody tr').first().waitFor()
  await activity.getByLabel('Action', { exact: true }).fill('access_token.create')
  await activity.getByLabel('Outcome', { exact: true }).selectOption('success')
  const filtered = page.waitForResponse(r => r.url().includes('/api/v1/activity?') && r.url().includes('action=access_token.create'))
  await click('Apply filters', activity)
  const result = await (await filtered).json()
  assert.ok(result.items.length === 50 && result.more)
  await activity.getByRole('cell', { name: 'Create token', exact: true }).first().waitFor()
  await click('Next', activity)
  await activity.getByText('Page 2', { exact: true }).waitFor()
  await click('Previous', activity)
  await activity.getByText('Page 1', { exact: true }).waitFor()
  await activity.locator('summary').first().click()
  await activity.getByText(/Affected:/).first().waitFor()
  await activity.getByLabel('Exact actor name').fill('no-such-synthetic-actor')
  await click('Apply filters', activity)
  await activity.getByText('No matching activity.', { exact: true }).waitFor()
  await click('Reset filters', activity)
  await activity.locator('tbody tr').first().waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Activity log must fit narrow viewport')
  assert.ok(!(await activity.textContent()).includes(password), 'Activity log exposed credential')
  await page.setViewportSize({ width: 1200, height: 800 })
  assert.deepEqual(errors, [])
  await shellTheme(browser, origin, password, lan)
  const warning = 'Warning: explicit HTTP sends credentials and session cookies without TLS. Use HTTPS for public deployments.\n'
  assert.ok(stderr === (lan ? warning.repeat(2) : ''), 'Unexpected startup diagnostics')
  console.log('Chrome account, directory, session and layout checks passed for ' + origin)
} finally {
  await browser?.close()
  proxy?.close()
  server.kill()
  await ended
  await rm(data, { recursive: true, force: true, maxRetries: 3 })
}
