import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { request } from 'node:http'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'

const binary = '/lab/bin/envshelf'
const data = mkdtempSync('/tmp/envshelf-exp407-')
const origin = 'http://127.0.0.1:18083'
const password = 'Aa1' + randomBytes(24).toString('hex')
const key = randomBytes(32).toString('base64')
console.log('TOK_SECRET ' + password)
console.log('TOK_SECRET ' + key)
const policyPath = '/api/v1/settings/security/ip-whitelist'
const probe = createServer()
let ipv6 = true
let ipv6Reason = ''
try {
  probe.listen(0, '::1')
  await once(probe, 'listening')
  probe.close()
  await once(probe, 'close')
} catch (error) {
  if (!['EADDRNOTAVAIL', 'EAFNOSUPPORT', 'EPROTONOSUPPORT'].includes(error.code)) {
    throw error
  }
  ipv6 = false
  ipv6Reason = error.code
}
const env = {
  ENVSHELF_DATA_DIR: data,
  ENVSHELF_MASTER_KEY: key,
  ENVSHELF_LISTEN_ADDR: ipv6 ? '[::]:18082' : '127.0.0.1:18082',
  ENVSHELF_ORIGIN: origin,
  ENVSHELF_TRUSTED_PROXIES: '127.0.0.2',
  ENVSHELF_USERNAME: 'tester',
  ENVSHELF_PASSWORD: password,
}
let app
let exited
let logs = ''
let browser
let cookie = ''
let token = ''

async function start() {
  app = spawn(binary, ['serve'], { env })
  exited = once(app, 'exit')
  app.stdout.on('data', chunk => { logs += chunk.toString() })
  app.stderr.on('data', chunk => { logs += chunk.toString() })
  const controller = new AbortController()
  try {
    await Promise.race([
      once(app.stdout, 'data'),
      exited.then(() => { throw new Error('server exited during startup') }),
      delay(15000, undefined, { signal: controller.signal }).then(() => {
        throw new Error('server startup timeout')
      }),
    ])
  } finally {
    controller.abort()
  }
}

async function stop() {
  if (app && app.exitCode === null) {
    app.kill()
  }
  if (exited) {
    await exited
  }
}

function call(path, options = {}) {
  const {
    method = 'GET', body, expected = 200, local = '127.0.0.1',
    via = true, host = '127.0.0.1', session = cookie, bearer,
    extra = {},
  } = options
  return new Promise((resolve, reject) => {
    const headers = { Host: '127.0.0.1:18083', Origin: origin, ...extra }
    if (session) {
      headers.Cookie = session
    }
    if (bearer) {
      headers.Authorization = 'Bearer ' + bearer
    }
    const payload = body === undefined ? undefined : JSON.stringify(body)
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json'
      headers['Content-Length'] = Buffer.byteLength(payload)
    }
    const req = request({ hostname: host, port: via ? 18083 : 18082, path, method,
      localAddress: local, headers, agent: false }, response => {
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('error', reject)
      response.on('end', () => {
        try {
          assert.equal(response.statusCode, expected, path + ' response status')
          assert.equal(response.headers['cache-control'], 'no-store', path + ' cache policy')
          const setCookie = response.headers['set-cookie']
          if (setCookie && setCookie.length) {
            cookie = setCookie[0].split(';')[0]
          }
          const text = Buffer.concat(chunks).toString('utf8')
          resolve(response.headers['content-type'] === 'text/plain; charset=utf-8' ? text : (text ? JSON.parse(text) : null))
        } catch (error) {
          reject(error)
        }
      })
    })
    req.on('error', reject)
    req.setTimeout(15000, () => req.destroy(new Error('request timeout')))
    req.end(payload)
  })
}

const save = (enabled, entries, revision, expected = 200) =>
  call(policyPath, { method: 'PUT', body: { enabled, entries, revision }, expected })

function recover(masterKey, expected) {
  const res = spawnSync(binary, ['security', 'disable-ip-whitelist'], {
    env: { ...env, ENVSHELF_MASTER_KEY: masterKey }, encoding: 'utf8', timeout: 15000,
  })
  assert.equal(res.status, expected, 'offline recovery status')
  logs += res.stdout ?? ''
  logs += res.stderr ?? ''
}

try {
  await start()
  // Real Nginx in a separate container, proxy_bind sets its actual TCP peer.
  await call('/healthz', { session: '' })
  await call('/healthz', { via: false, session: '' })
  await call('/healthz', { via: false, local: '127.0.0.2', session: '', expected: 403 })
  for (const header of ['invalid', '127.0.0.1, 127.0.0.3', '127.0.0.1:80']) {
    await call('/healthz', { via: false, local: '127.0.0.2', session: '', expected: 403, extra: { 'X-Real-IP': header } })
  }
  await call('/healthz', { via: false, local: '127.0.0.2', session: '', expected: 403, extra: { 'X-Real-IP': ['127.0.0.1', '127.0.0.3'] } })
  await call('/api/v1/auth/login', { method: 'POST', body: { username: 'tester', password }, session: '' })
  let policy = await call(policyPath)
  assert.deepEqual(policy, { enabled: false, entries: [], revision: 1, currentClientIp: '127.0.0.1' })

  browser = await chromium.launch({ channel: 'chrome' })
  console.log('Chrome version ' + browser.version())
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.name))
  page.setDefaultTimeout(12000)
  await page.goto(origin)
  await page.getByLabel('Username', { exact: true }).fill('tester')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByTestId('signed-in-user').waitFor()
  assert.equal(await page.getByTestId('signed-in-user').innerText(), 'tester')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Security', exact: true }).click()
  const ui = page.locator('.security-settings')
  await ui.getByText('127.0.0.1', { exact: true }).waitFor()
  const button = name => ui.getByRole('button', { name, exact: true })
  await button('Add IP or CIDR').click()
  await ui.getByLabel('IP or CIDR rule 1', { exact: true }).fill('127.0.0.1')
  await button('Add IP or CIDR').click()
  await ui.getByLabel('IP or CIDR rule 2', { exact: true }).fill('0.0.0.0/0')
  await ui.getByText('A /0 network allows every address of that IP family.', { exact: true }).waitFor()
  await ui.getByRole('button', { name: 'Remove rule 2', exact: true }).click()
  if (ipv6) {
    await button('Add IP or CIDR').click()
    await ui.getByLabel('IP or CIDR rule 2', { exact: true }).fill('::1')
  }
  await ui.getByLabel('Enable IP whitelist', { exact: true }).check()
  await button('Save IP whitelist').click()
  await ui.getByText('IP whitelist saved.', { exact: true }).waitFor()
  policy = await call(policyPath)
  const expectedRules = ipv6 ? ['127.0.0.1/32', '::1/128'] : ['127.0.0.1/32']
  assert.deepEqual(policy, { enabled: true, entries: expectedRules, revision: 2, currentClientIp: '127.0.0.1' })

  // Nginx must replace forged X-Real-IP with the genuine 127.0.0.3 peer.
  for (const via of [true, false]) {
    for (const path of ['/healthz', '/api/v1/auth/me', '/api/v1/no-such-route', '/assets/missing.js', '/']) {
      await call(path, { via, local: '127.0.0.3', expected: 403, extra: { 'X-Real-IP': '127.0.0.1', 'X-Forwarded-For': '127.0.0.1' } })
    }
  }
  await call('/healthz', { via: false, session: '' })
  if (ipv6) {
    await call('/healthz', { via: false, host: '::1', local: '::1', session: '' })
  }
  const folder = await call('/api/v1/folders', { method: 'POST', body: { name: 'IP fixture' } })
  const collection = await call('/api/v1/folders/' + folder.id + '/collections', { method: 'POST', body: { name: 'fixture' } })
  const created = await call('/api/v1/tokens', { method: 'POST', body: { name: 'fixture', expiresAt: null, collectionIds: [collection.id] } })
  token = created.token
  console.log('TOK_SECRET ' + token)
  const exportPath = '/api/v1/collections/' + collection.id + '/export'
  for (const via of [true, false]) {
    assert.equal(await call(exportPath, { via, session: '', bearer: token }), '')
    await call(exportPath, { via, local: '127.0.0.3', session: '', bearer: token, expected: 403, extra: { 'X-Real-IP': '127.0.0.1' } })
  }
  const tokenPath = '/api/v1/tokens/' + created.id
  const tokenPolicy = (revision, entries) => call(tokenPath, {
    method: 'PATCH', body: { revision, ipWhitelist: { enabled: true, entries } },
  })
  assert.equal((await tokenPolicy(1, ['127.0.0.3'])).revision, 2)
  for (const via of [true, false]) {
    // Global allows .1, token denies it; token allows .3, global denies it.
    await call(exportPath, { via, session: '', bearer: token, expected: 403 })
    await call(exportPath, { via, local: '127.0.0.3', session: '', bearer: token, expected: 403 })
    assert.equal(await call(exportPath, { via }), '')
  }
  assert.equal((await tokenPolicy(2, ['127.0.0.1'])).revision, 3)
  for (const via of [true, false]) {
    assert.equal(await call(exportPath, { via, session: '', bearer: token }), '')
  }
  await save(true, [], 2, 400)
  await save(true, ['127.0.0.3'], 2, 400)
  await save(true, expectedRules, 1, 409)
  assert.equal((await save(true, expectedRules, 2)).revision, 2)
  const changedRules = [...expectedRules, '127.0.0.4/32'].sort()
  assert.equal((await save(true, changedRules, 2)).revision, 3)
  await button('Save IP whitelist').click()
  await ui.getByText('The policy changed elsewhere. The latest policy was refreshed; review it before retrying.', { exact: true }).waitFor()
  assert.deepEqual(await ui.locator('.security-rule input').evaluateAll(inputs => inputs.map(input => input.value)), changedRules)
  await button('Save IP whitelist').click()
  await ui.getByText('IP whitelist saved.', { exact: true }).waitFor()
  assert.equal((await call(policyPath)).revision, 3)
  assert.deepEqual(errors, [])
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]), [0, 0, ''])
  await browser.close()
  browser = undefined

  await stop()
  await start()
  assert.equal((await call(policyPath)).revision, 3)
  await call('/healthz', { via: false, local: '127.0.0.3', expected: 403 })
  await stop()
  recover(randomBytes(32).toString('base64'), 1)
  await start()
  assert.equal((await call(policyPath)).revision, 3)
  await call('/healthz', { local: '127.0.0.3', expected: 403 })
  await stop()
  recover(key, 0)
  recover(key, 0)
  await start()
  assert.deepEqual(await call(policyPath), { enabled: false, entries: changedRules, revision: 4, currentClientIp: '127.0.0.1' })
  await call('/healthz', { local: '127.0.0.3' })
  // After offline global disable and restart, token restriction still applies.
  for (const via of [true, false]) {
    assert.equal(await call(exportPath, { via, session: '', bearer: token }), '')
    await call(exportPath, { via, local: '127.0.0.3', session: '', bearer: token, expected: 403,
      extra: { 'X-Real-IP': '127.0.0.1', 'X-Forwarded-For': '127.0.0.1' } })
    assert.equal(await call(exportPath, { via, local: '127.0.0.3' }), '')
  }

  await call('/healthz', { via: false, local: '127.0.0.2', expected: 403 })
  await stop()
  for (const name of readdirSync(data)) {
    const path = data + '/' + name
    if (statSync(path).isFile()) {
      const bytes = readFileSync(path)
      for (const marker of [password, key, token]) {
        assert.equal(bytes.includes(Buffer.from(marker)), false, 'secret leaked into ' + name)
      }
    }
  }
  for (const marker of [password, key, token]) {
    assert.equal(logs.includes(marker), false, 'secret leaked into process logs')
  }
  console.log('IP407 ' + JSON.stringify({
    direct: true, nginx: true, spoofRejected: true, invalidTrustedHeaderRejected: true,
    allPathsDenied: true, validBearerGated: true, tokenPolicyAndGlobal: true, tokenPolicyAfterRecovery: true, webSettings: true, zeroPrefixWarning: true,
    selfLockoutRejected: true, revisionConflictAndRefresh: true, noOpRevision: true,
    restartPersistence: true, wrongKeyRecoveryRejected: true, offlineRecoveryPreservedRules: true,
    disabledStillValidatesTrustedHeader: true, secretAbsentFromDatabaseAndLogs: true,
    ipv6, ipv6Reason,
  }))
} finally {
  await browser?.close()
  await stop()
  rmSync(data, { recursive: true, force: true, maxRetries: 3 })
}
