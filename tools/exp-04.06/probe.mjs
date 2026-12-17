import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { request, createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

const data = mkdtempSync('/tmp/envshelf-exp406-')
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
          const responseBytes = Buffer.concat(chunks)
          const exportPath = path.match(/^\/api\/v1\/collections\/([1-9][0-9]*)\/export$/)
          if (exportPath) {
            assert.equal(response.headers['cache-control'], 'no-store', path + ' cache policy')
            if (expected === 200) {
              assert.equal(response.headers['content-type'], 'text/plain; charset=utf-8')
              assert.equal(response.headers['content-disposition'], 'attachment; filename="collection-' + exportPath[1] + '.env"')
              assert.equal(String(response.headers['content-length']), String(responseBytes.length))
            } else {
              assert.equal(response.headers['content-type'], 'application/json')
              assert.equal(response.headers['content-disposition'], undefined)
            }
          }
          const text = responseBytes.toString()
          resolve(response.headers['content-type'] === 'text/plain; charset=utf-8' ? responseBytes : (text ? JSON.parse(text) : null))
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
      assert.equal(bytes.includes(Buffer.from(secret)), false, 'secret material leaked into ' + file)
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


const shell = [
  'set -eu',
  'umask 077',
  'TMP_FILE=$(mktemp .env.tmp.XXXXXX)',
  'trap \'rm -f -- "$TMP_FILE"\' EXIT',
  'curl --fail --silent --show-error --max-time 10 --header "Authorization: Bearer $ENV_TOKEN" "$EXPORT_URL" --output "$TMP_FILE"',
  'mv -f -- "$TMP_FILE" .env',
].join('\n')

async function download(directory, url, credential) {
  const child = spawn('/bin/sh', ['-c', shell], {
    cwd: directory,
    env: { ...process.env, ENV_TOKEN: credential, EXPORT_URL: url },
    stdio: 'ignore',
  })
  const [status] = await once(child, 'exit')
  return status
}

const targetDir = mkdtempSync('/tmp/envshelf-exp406-curl-')
let shortServer
try {
  await start()
  console.log('TOK_SECRET ' + password)
  await login()
  const folder = await call('/api/v1/folders', 'POST', { name: 'export-fixtures' })
  const first = await call('/api/v1/folders/' + folder.id + '/collections', 'POST', { name: 'source' })
  const second = await call('/api/v1/folders/' + folder.id + '/collections', 'POST', { name: 'destination' })
  const path = '/api/v1/collections/' + first.id
  const emptyPath = '/api/v1/collections/' + second.id
  await call(path + '/variables', 'POST', { key: 'Z', value: '中文', remark: 'not exported' })
  await call(path + '/variables', 'POST', { key: 'A', value: '' })
  const expected = Buffer.from('A=\nZ=中文\n')
  const token = await call('/api/v1/tokens', 'POST', { name: 'export credential', expiresAt: null, collectionIds: [first.id] })
  console.log('TOK_SECRET ' + token.token)
  const sessionBytes = await call(path + '/export')
  assert.deepEqual(sessionBytes, expected)
  assert.deepEqual(await call(path + '/export', 'GET', undefined, '', 200, token.token), expected)
  assert.deepEqual(await call(emptyPath + '/export'), Buffer.alloc(0))
  await call(emptyPath + '/export', 'GET', undefined, '', 403, token.token)
  await call(path + '/export', 'GET', undefined, cookie, 400, token.token)
  await call('/api/v1/folders', 'GET', undefined, '', 401, token.token)

  const preview = await call(emptyPath + '/import/preview', 'POST', { mode: 'replace_all', content: sessionBytes.toString('utf8') })
  await call(emptyPath + '/import/apply', 'POST', { mode: 'replace_all', content: sessionBytes.toString('utf8'), previewToken: preview.previewToken })
  const roundTripBytes = await call(emptyPath + '/export')
  assert.deepEqual(roundTripBytes, expected)
  assert.equal(digest(roundTripBytes), digest(expected))

  const destination = targetDir + '/.env'
  const url = origin + path + '/export'
  writeFileSync(destination, 'previous file\n')
  assert.equal(await download(targetDir, url, token.token), 0)
  assert.deepEqual(readFileSync(destination), expected)
  const verifyPreserved = async (failureURL, secret) => {
    assert.notEqual(await download(targetDir, failureURL, secret), 0)
    assert.deepEqual(readFileSync(destination), expected)
    assert.deepEqual(readdirSync(targetDir), ['.env'])
  }
  await verifyPreserved(origin + emptyPath + '/export', token.token)
  await verifyPreserved(url, 'invalid')
  await call(path + '/variables', 'POST', { key: 'BAD', value: 'line\rending' })
  const beforeRejected = await call(path + '/variables')
  const rejected = await call(path + '/export', 'GET', undefined, '', 422, token.token)
  assert.equal(rejected.code, 'export_incompatible')
  assert.deepEqual(rejected.details, [{ key: 'BAD', code: 'CR' }])
  assert.deepEqual(await call(path + '/variables'), beforeRejected)
  await verifyPreserved(url, token.token)
  await call('/api/v1/tokens/' + token.id + '/revoke', 'POST', { revision: 1 })
  await verifyPreserved(url, token.token)

  // Real curl must reject a truncated response even when the HTTP status is 200.
  shortServer = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Length': '100', Connection: 'close' })
    res.end('short')
  })
  shortServer.listen(0, '127.0.0.1')
  await once(shortServer, 'listening')
  await verifyPreserved('http://127.0.0.1:' + shortServer.address().port + '/export', token.token)
  const secretMarkers = [token.token, password, 'line\rending']
  assertNoSecretOnDisk(secretMarkers)
  for (const secret of secretMarkers) {
    assert.equal(logs.includes(secret), false)
  }
  console.log('EXPORT ' + JSON.stringify({
    sessionBearerEqual: true,
    headersNoStore: true,
    successHeaders: true,
    emptyZeroBytes: true,
    grantIsolation: true,
    mixedRejected: true,
    nonExportDenied: true,
    roundTripBytes: true,
    roundTripSha256: digest(roundTripBytes),
    rejectedCollectionUnchanged: true,
    sha256: digest(expected),
    curlAtomicReplace: true,
    curlPreservesOn401403422AndTruncation: true,
    revokedDenied: true,
    secretAbsentFromDatabaseAndLogs: true,
  }))
} finally {
  if (shortServer) {
    await new Promise(resolve => shortServer.close(resolve))
  }
  await stop()
  rmSync(data, { recursive: true, force: true, maxRetries: 3 })
  rmSync(targetDir, { recursive: true, force: true, maxRetries: 3 })
}
