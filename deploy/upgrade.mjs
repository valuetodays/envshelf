import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import assert from 'node:assert/strict'

const port = createServer()
port.listen(0, '127.0.0.1')
await once(port, 'listening')
const address = '127.0.0.1:' + port.address().port
port.close()
await once(port, 'close')
const origin = 'http://' + address
const dir = await mkdtemp(join(tmpdir(), 'p03-'))
const secret = randomBytes(28).toString('hex')
const password = 'Aa1' + randomBytes(20).toString('hex')
const env = { ...process.env, ENVSHELF_DATA_DIR: dir, ENVSHELF_ORIGIN: origin,
  ENVSHELF_MASTER_KEY: randomBytes(32).toString('base64'), ENVSHELF_LISTEN_ADDR: address,
  ENVSHELF_USERNAME: 'first', ENVSHELF_PASSWORD: password }
delete env.ENVSHELF_MASTER_KEY_FILE
let cookie = ''
let logs = ''
async function api(path, body) {
  const response = await fetch(origin + '/api/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { origin, cookie, 'content-type': 'application/json', connection: 'close' },
    body: JSON.stringify(body)
  })
  assert.equal(response.status, 200)
  if (response.headers.has('set-cookie')) {
    cookie = response.headers.get('set-cookie').split(';')[0]
  }
  return response.json()
}
const login = () => api('auth/login', { username: 'first', password })
async function run(binary, fn) {
  const child = spawn(binary, ['serve'], { env, windowsHide: true })
  const ended = once(child, 'exit')
  child.stderr.on('data', b => { logs += b })
  child.stdout.on('data', b => { logs += b })
  try {
    await Promise.race([once(child.stdout, 'data'), ended.then(() => assert.fail('Startup failed'))])
    await fn()
  } finally {
    child.kill()
    await ended
  }
}
try {
  await run(process.argv[2], login)
  delete env.ENVSHELF_USERNAME
  delete env.ENVSHELF_PASSWORD
  // Optional intermediate binary creates the encrypted data before upgrade.
  await run(process.argv[4] ?? process.argv[3], async () => {
    assert.equal((await api('auth/me')).id, 1)
    await login()
    await api('folders', { name: 'test' })
    await api('folders/1/collections', { name: 'dev' })
    await api('collections/1/variables', { key: 'TEST', value: secret })
  })
  await run(process.argv[3], async () => {
    assert.equal((await api('auth/me')).id, 1)
    assert.ok((await api('variables/1/reveal', { purpose: 'reveal' })).value === secret)
  })
  if (process.argv[4]) {
    const file = join(dir, 'envshelf.db')
    const before = await readFile(file)
    const old = spawnSync(process.argv[4], ['serve'], { env, windowsHide: true, timeout: 10000 })
    assert.ok(!old.error && old.status > 0 && old.stderr.includes('Database initialization failed'))
    assert.ok(before.equals(await readFile(file)))
    logs += old.stdout.toString() + old.stderr.toString()
    console.log('Intermediate binary refused upgrade result without modifying the database')
  }
  for (const file of await readdir(dir)) {
    assert.ok(!(await readFile(join(dir, file))).includes(secret))
  }
  for (const marker of [secret, password, env.ENVSHELF_MASTER_KEY, cookie]) {
    assert.ok(!logs.includes(marker))
  }
  console.log('002 session, login, upgrade, restart, database and log checks passed')
} finally {
  await rm(dir, { recursive: true, force: true })
}
