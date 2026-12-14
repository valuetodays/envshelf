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
const password = randomBytes(18).toString('hex')
const changed = randomBytes(18).toString('hex')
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
const server = spawn(binary, ['serve'], { env, windowsHide: true })
const ended = once(server, 'exit')
let stderr = ''
server.stderr.on('data', chunk => { stderr += chunk })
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
  await page.goto(origin)
  await button('Sign in').waitFor()
  await visible('Connected')
  await click('Check again')
  await visible('Connected')
  await login('first', password)
  await page.reload()
  await visible('Welcome, first')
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
  assert.ok(cookie.httpOnly && cookie.sameSite === 'Strict' && !cookie.secure && cookie.path === '/')
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]), [0, 0, ''])
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  for (const action of ['Disable', 'Enable', 'Reset password', 'Rename']) {
    await click(action)
    await submit(action, action === 'Rename' ? ['third'] : action === 'Reset password' ? [changed] : [])
  }
  await visible('third')
  await click('Sign out')
  await button('Sign in').waitFor()
  assert.equal((await page.context().cookies(origin)).length, 0)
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
  assert.equal(await page.locator('article').count(), 1)
  assert.deepEqual(errors, [])
  const warning = 'Warning: explicit HTTP sends credentials and session cookies without TLS. Use HTTPS for public deployments.\n'
  assert.ok(stderr === (lan ? warning : ''), 'Unexpected startup diagnostics')
  console.log('Chrome account, directory, session and layout checks passed for ' + origin)
} finally {
  await browser?.close()
  proxy?.close()
  server.kill()
  await ended
  await rm(data, { recursive: true, force: true, maxRetries: 3 })
}
