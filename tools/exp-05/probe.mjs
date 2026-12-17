import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const root = await mkdtemp(join(tmpdir(), 'envshelf-exp05-'))
const binary = resolve('bin/envshelf' + (process.platform === 'win32' ? '.exe' : ''))
const key = randomBytes(32).toString('base64')
const password = 'Aa1' + randomBytes(18).toString('hex')
const value = 'synthetic-' + randomBytes(20).toString('hex')
const source = join(root, 'source')
const target = join(root, 'target')
const migration = join(root, 'migration')
const backup = join(root, 'backup.db')
let server
let ended
let origin
const port = createServer()
port.listen(0, '127.0.0.1')
await once(port, 'listening')
const address = '127.0.0.1:' + port.address().port
port.close()
await once(port, 'close')
origin = 'http://' + address
function env(dir, master = key) {
  const vars = { ...process.env, ENVSHELF_DATA_DIR: dir, ENVSHELF_MASTER_KEY: master, ENVSHELF_USERNAME: 'first', ENVSHELF_PASSWORD: password, ENVSHELF_LISTEN_ADDR: address, ENVSHELF_ORIGIN: origin, ENVSHELF_TRUSTED_PROXIES: '', ENVSHELF_ACTIVITY_RETENTION_DAYS: '90' }
  delete vars.ENVSHELF_MASTER_KEY_FILE
  return vars
}
async function start(dir) {
  server = spawn(binary, ['serve'], { env: env(dir), windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] })
  ended = once(server, 'exit')
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null || server.signalCode !== null) {
      throw new Error('Server exited before readiness')
    }
    try {
      if ((await fetch(origin + '/healthz', { signal: AbortSignal.timeout(500) })).ok) {
        return
      }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error('Server readiness timeout')
}
async function stop() {
  if (server) {
    server.kill()
    await ended
    server = undefined
  }
}
async function cli(dir, args, ok = true, master = key) {
  try {
    const result = await execute(binary, args, { env: env(dir, master), timeout: 30000, windowsHide: true })
    assert.ok(ok && result.stdout.includes('[SUCCESS]'), 'Unexpected CLI success')
    return result.stdout
  } catch (error) {
    if (!ok && error.code === 1) {
      return ''
    }
    throw new Error('Unexpected CLI result: ' + args[0] + ' (expected success=' + ok + ')')
  }
}
async function api(path, { method = 'GET', body, cookie, token, status = 200 } = {}) {
  const headers = { Origin: origin }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (cookie) {
    headers.Cookie = cookie
  }
  if (token) {
    headers.Authorization = 'Bearer ' + token
  }
  const response = await fetch(origin + '/api/v1/' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) })
  assert.equal(response.status, status, method + ' ' + path)
  return response
}
async function login() {
  const response = await api('auth/login', { method: 'POST', body: { username: 'first', password } })
  const cookie = response.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie, 'Missing session cookie')
  return cookie
}
async function digest(path) {
  return createHash('sha256').update(await readFile(path)).digest('hex')
}
try {
  await mkdir(source)
  await start(source)
  const cookie = await login()
  const folder = await (await api('folders', { method: 'POST', body: { name: 'fixture' }, cookie })).json()
  const collection = await (await api('folders/' + folder.id + '/collections', { method: 'POST', body: { name: 'dev' }, cookie })).json()
  const variable = await (await api('collections/' + collection.id + '/variables', { method: 'POST', body: { key: 'CHECK', value, remark: 'synthetic remark' }, cookie })).json()
  const tokenResult = await (await api('tokens', { method: 'POST', body: { name: 'fixture-token', expiresAt: null, collectionIds: [collection.id] }, cookie })).json()
  const token = tokenResult.token
  assert.ok(typeof token === 'string' && token.startsWith('esat_'), 'Missing generated token')
  const exportPath = 'collections/' + collection.id + '/export'
  const expected = 'CHECK=' + value + '\n'
  assert.ok(await (await api(exportPath, { token })).text() === expected, 'Initial export mismatch')
  const log = await (await api('activity?limit=100', { cookie })).text()
  assert.ok(!log.includes(value) && !log.includes(password) && !log.includes(token) && !log.includes(key), 'Activity exposed secret')
  assert.ok(JSON.parse(log).items.some(item => item.action === 'collection.export' && item.actorType === 'access_token' && item.sourceIp), 'Machine export audit missing')
  await api('activity', { token, status: 401 })
  await cli(source, ['backup', '--output', backup])
  const hash = await digest(backup)
  await cli(source, ['backup', '--output', backup], false)
  await cli(source, ['restore', '--input', backup, '--replace'], false)
  assert.ok(await digest(backup) === hash, 'Backup changed')
  await api('variables/' + variable.id, { method: 'PATCH', body: { value: 'changed-after-snapshot' }, cookie, status: 204 })
  await stop()
  await cli(target, ['restore', '--input', backup], false, randomBytes(32).toString('base64'))
  await cli(target, ['restore', '--input', backup])
  await start(target)
  await api('auth/me', { cookie, status: 401 })
  const restoredCookie = await login()
  assert.ok(await (await api(exportPath, { cookie: restoredCookie })).text() === expected, 'Restored export mismatch')
  await api(exportPath, { token, status: 401 })
  const events = await (await api('activity?action=database.restore', { cookie: restoredCookie })).json()
  assert.ok(events.items.length === 1 && events.items[0].actorType === 'operator', 'Restore audit missing')
  await stop()
  await cli(target, ['restore', '--input', backup], false)
  const oldHash = await digest(join(target, 'envshelf.db'))
  const output = await cli(target, ['restore', '--input', backup, '--replace'])
  const original = output.match(/^Original preserved: (.+)$/m)?.[1]?.trim()
  assert.ok(original && await digest(original) === oldHash, 'Original was not preserved')
  await cli(migration, ['restore', '--input', backup, '--preserve-tokens'])
  await start(migration)
  await api('auth/me', { cookie, status: 401 })
  assert.ok(await (await api(exportPath, { token })).text() === expected, 'Preserved token export mismatch')
  await stop()
  assert.ok(await digest(backup) === hash, 'Restore modified input')
  if (process.platform !== 'win32') {
    assert.equal((await stat(backup)).mode & 0o777, 0o600)
  }
  console.log('PASS native CLI backup/restore, encryption round-trip, audit, session/token safety, no-clobber, live exclusion and checksum')
} finally {
  await stop()
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  console.log('PASS disposable fixture cleanup')
}
