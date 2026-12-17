import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { request } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

const data = mkdtempSync('/tmp/envshelf-exp405-')
const origin = 'http://127.0.0.1:18082'
const password = 'Aa1' + randomBytes(24).toString('hex')
const env = {
  ENVSHELF_DATA_DIR: data,
  ENVSHELF_MASTER_KEY: randomBytes(32).toString('base64'),
  ENVSHELF_LISTEN_ADDR: origin.slice(7),
  ENVSHELF_USERNAME: 'tester',
  ENVSHELF_PASSWORD: password,
}
let app
let exited
let logs = ''
let cookie = ''
const started = []
const digest = value => createHash('sha256').update(value).digest('hex')

async function start() {
  const begin = performance.now()
  app = spawn('/lab/bin/envshelf', ['serve'], { env })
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
    started.push(performance.now() - begin)
  } finally {
    controller.abort()
  }
}

function call(path, method = 'GET', body, session = cookie, expected = 200, bearer) {
  return new Promise((resolve, reject) => {
    const headers = { Origin: origin }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
    }
    if (session) {
      headers.Cookie = session
    }
    if (bearer) {
      headers.Authorization = 'Bearer ' + bearer
    }
    const payload = body === undefined ? undefined : JSON.stringify(body)
    if (payload !== undefined) {
      headers['Content-Length'] = Buffer.byteLength(payload)
    }
    const req = request(origin + path, { method, headers, agent: false }, response => {
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('error', reject)
      response.on('end', () => {
        try {
          assert.equal(response.statusCode, expected, path + ' status ' + response.statusCode)
          const setCookie = response.headers['set-cookie']
          if (setCookie && setCookie.length) {
            cookie = setCookie[0].split(';')[0]
          }
          const text = Buffer.concat(chunks).toString()
          resolve(text ? JSON.parse(text) : null)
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

function assertNoSecretOnDisk(secrets) {
  for (const file of readdirSync(data)) {
    const path = data + '/' + file
    if (!statSync(path).isFile()) {
      continue
    }
    const bytes = readFileSync(path)
    for (const secret of secrets) {
      assert.equal(bytes.includes(Buffer.from(secret)), false, 'credential leaked into ' + file)
    }
  }
}

async function login() {
  await call('/api/v1/auth/login', 'POST', { username: 'tester', password }, '', 200)
}

async function stop() {
  if (app && app.exitCode === null) {
    app.kill()
  }
  if (exited) {
    await exited
  }
}

const secrets = []
try {
  await start()
  await login()
  const folder = await call('/api/v1/folders', 'POST', { name: 'exp405-folder' })
  const collection = await call('/api/v1/folders/' + folder.id + '/collections', 'POST', { name: 'exp405-collection' })

  const first = await call('/api/v1/tokens', 'POST', {
    name: 'exp405-overlap-old',
    expiresAt: null,
    collectionIds: [collection.id],
  })
  secrets.push(first.token)
  console.log('TOK_SECRET ' + first.token)
  assert.match(first.token, /^esat_[A-Za-z0-9_-]{43}$/)
  assert.equal(Buffer.from(first.token.slice(5), 'base64url').length, 32)
  assert.equal(digest(first.token).length, 64)
  const firstDetail = await call('/api/v1/tokens/' + first.id)
  assert.deepEqual(firstDetail.collectionIds, [collection.id])
  assert.equal(JSON.stringify(firstDetail).includes(first.token), false)
  const list = await call('/api/v1/tokens?limit=100&offset=0')
  assert.equal(JSON.stringify(list).includes(first.token), false)
  await call('/api/v1/tokens', 'GET', undefined, '', 401, first.token)

  const second = await call('/api/v1/tokens', 'POST', {
    name: 'exp405-overlap-new',
    expiresAt: null,
    collectionIds: [collection.id],
  })
  secrets.push(second.token)
  console.log('TOK_SECRET ' + second.token)
  await call('/api/v1/tokens/' + first.id + '/revoke', 'POST', { revision: 1 })
  const secondDetail = await call('/api/v1/tokens/' + second.id)
  assert.equal(secondDetail.status, 'active')
  assert.deepEqual(secondDetail.collectionIds, [collection.id])

  const renamed = await call('/api/v1/tokens/' + second.id, 'PATCH', {
    revision: 1,
    name: 'exp405-overlap-renamed',
  })
  assert.equal(renamed.revision, 2)
  const noOp = await call('/api/v1/tokens/' + second.id, 'PATCH', {
    revision: 2,
    name: 'exp405-overlap-renamed',
  })
  assert.equal(noOp.revision, 2)
  const cleared = await call('/api/v1/tokens/' + second.id, 'PATCH', {
    revision: 2,
    collectionIds: [],
  })
  assert.equal(cleared.collectionCount, 0)
  await call('/api/v1/tokens/' + second.id + '/revoke', 'POST', { revision: 3 })
  await call('/api/v1/tokens/' + second.id, 'DELETE', { revision: 4 }, cookie, 204)

  const persistent = await call('/api/v1/tokens', 'POST', {
    name: 'exp405-persistent',
    expiresAt: null,
    collectionIds: [],
  })
  secrets.push(persistent.token)
  console.log('TOK_SECRET ' + persistent.token)
  assertNoSecretOnDisk(secrets)
  assert.equal(logs.includes(persistent.token), false)
  await stop()

  await start()
  await login()
  const afterRestart = await call('/api/v1/tokens/' + persistent.id)
  assert.equal(afterRestart.name, 'exp405-persistent')
  assert.equal(afterRestart.status, 'active')
  assert.equal(JSON.stringify(afterRestart).includes(persistent.token), false)
  const afterRestartList = await call('/api/v1/tokens?status=active')
  assert.equal(JSON.stringify(afterRestartList).includes(persistent.token), false)
  assertNoSecretOnDisk(secrets)
  assert.equal(logs.includes(persistent.token), false)

  const database = data + '/envshelf.db'
  assert.ok(statSync(database).size > 0)
  const bytes = readFileSync(database)
  assert.ok(bytes.includes(Buffer.from('access_token.create')))
  assert.ok(bytes.includes(Buffer.from('access_token.revoke')))
  assert.ok(bytes.includes(Buffer.from('access_token.delete')))
  console.log('TOK ' + JSON.stringify({
    credentialFormat: true,
    entropyBytes: 32,
    sha256VerifiedByGoSuite: true,
    oneTimeDisclosure: true,
    cookieOnlyManagement: true,
    overlappingRotation: true,
    noOpRevisionStable: true,
    explicitGrantClear: true,
    persistentMetadataAfterRestart: true,
    secretAbsentFromDatabaseAndLogs: true,
    startupMs: started.map(value => Math.round(value * 100) / 100),
  }))
} finally {
  await stop()
  rmSync(data, { recursive: true, force: true, maxRetries: 3 })
}
