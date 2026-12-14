import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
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
port.close()
await once(port, 'close')
const data = await mkdtemp(join(tmpdir(), 'envshelf-ui-'))
const password = randomBytes(18).toString('hex')
const changed = randomBytes(18).toString('hex')
const env = {
  ...process.env,
  ENVSHELF_DATA_DIR: data,
  ENVSHELF_MASTER_KEY: randomBytes(32).toString('base64'),
  ENVSHELF_LISTEN_ADDR: address,
  ENVSHELF_ORIGIN: '',
  ENVSHELF_USERNAME: 'first',
  ENVSHELF_PASSWORD: password,
}
delete env.ENVSHELF_MASTER_KEY_FILE
const server = spawn(binary, ['serve'], { env, windowsHide: true })
const ended = once(server, 'exit')
let browser
try {
  await Promise.race([once(server.stdout, 'data'), ended.then(() => assert.fail('Startup failed'))])
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.name))
  page.setDefaultTimeout(6000)
  const button = (name, root = page.locator('main')) => root.getByRole('button', { name, exact: true })
  const click = (name, root) => button(name, root).click()
  const visible = text => page.getByText(text, { exact: true }).first().waitFor()
  const dialog = page.getByRole('dialog')
  async function submit(name, values = []) {
    const inputs = dialog.locator('input')
    for (const [i, value] of values.entries()) {
      await inputs.nth(i).fill(value)
    }
    await click(name, dialog)
    await dialog.waitFor({ state: 'hidden' })
  }
  async function login(name, secret) {
    await page.getByLabel('Username', { exact: true }).fill(name)
    const input = page.locator('main input[type=password]')
    await input.fill(secret)
    await input.press('Enter')
    await visible('Welcome, ' + name)
  }
  await page.goto('http://' + address)
  await button('Sign in').waitFor()
  await visible('Connected')
  await click('Check again')
  await visible('Connected')
  await login('first', password)
  await click('Settings')
  await visible('Protected')
  const protectedRow = page.locator('article').filter({ hasText: 'Protected' })
  assert.equal(await protectedRow.locator('button').count(), 0)
  await click('Add user')
  await submit('Add user', ['second', password])
  await visible('second')
  await click('Add user')
  await dialog.locator('input').first().fill('second')
  await dialog.locator('input').last().fill(password)
  await click('Add user', dialog)
  await visible('That username is already in use.')
  assert.equal(await dialog.locator('input[type=password]').inputValue(), '')
  await click('Cancel', dialog)
  const cookie = (await page.context().cookies())[0]
  assert.ok(cookie.httpOnly && cookie.sameSite === 'Strict')
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]), [0, 0, ''])
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  for (const action of ['Disable', 'Enable', 'Reset password', 'Rename']) {
    await click(action)
    await submit(action, action === 'Rename' ? ['third'] : action === 'Reset password' ? [changed] : [])
  }
  await visible('third')
  await click('Sign out')
  await login('third', changed)
  await click('Settings')
  await visible('Protected')
  assert.equal(await protectedRow.locator('button').count(), 0)
  await click('My account')
  await click('Change username')
  await submit('Change username', [changed, 'fourth'])
  await click('Change password')
  await submit('Change password', [changed, password])
  await visible('Password changed. Sign in again.')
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
  assert.equal(await page.locator('article').count(), 1)
  assert.deepEqual(errors, [])
  console.log('Chrome account, directory, session and layout checks passed')
} finally {
  await browser?.close()
  server.kill()
  await ended
  await rm(data, { recursive: true, force: true, maxRetries: 3 })
}
