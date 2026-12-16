import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, readdirSync, statSync, mkdtempSync } from 'node:fs'
import { request } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

const data = mkdtempSync('/tmp/envshelf-')
const origin = 'http://127.0.0.1:18081'
const password = 'Aa1' + randomBytes(24).toString('hex')
const env = {
  ENVSHELF_DATA_DIR: data, ENVSHELF_MASTER_KEY: randomBytes(32).toString('base64'),
  ENVSHELF_LISTEN_ADDR: origin.slice(7), ENVSHELF_USERNAME: 'tester', ENVSHELF_PASSWORD: password,
}
let app, exited, cookie
const startupMs = []
const marker = 'synthetic-import-marker-404'
const prefix = '/api/v1/collections/1/'
const preview = prefix + 'import/preview'
const mode = 'replace_all'
const mb = 1 << 20
const sha = b => createHash('sha256').update(b).digest('hex')
async function start() {
  const begin = performance.now()
  app = spawn('/lab/bin/envshelf', ['serve'], { env })
  exited = once(app, 'exit')
  await Promise.race([once(app.stdout, 'data'), exited.then(() => assert.fail('startup'))])
  startupMs.push(performance.now() - begin)
}
function call(path, body, status = 200, chunked = false) {
  return new Promise((resolve, reject) => {
    const headers = { Origin: origin, 'Content-Type': 'application/json' }
    if (cookie) {
      headers.Cookie = cookie
    }
    if (body && !chunked) {
      headers['Content-Length'] = Buffer.byteLength(body)
    }
    const req = request(origin + path, { headers, method: body ? 'POST' : 'GET', agent: false }, res => {
      const parts = []
      res.on('data', p => parts.push(p))
      res.on('error', reject)
      res.on('end', () => {
        try {
          assert.equal(res.statusCode, status, path + ' status ' + res.statusCode)
          if (res.headers['set-cookie']) {
            cookie = res.headers['set-cookie'][0].split(';')[0]
          }
          const text = Buffer.concat(parts).toString()
          if (path.includes('/import/')) {
            assert.ok(!text.includes(marker))
          }
          resolve(JSON.parse(text))
        } catch (e) {
          reject(e)
        }
      })
    })
    req.on('error', reject)
    req.setTimeout(100000, () => req.destroy(new Error('timeout')))
    if (chunked) {
      req.write(body)
      req.end()
    } else {
      req.end(body)
    }
  })
}
function rss() {
  return Number(readFileSync('/proc/' + app.pid + '/status', 'utf8').match(/VmRSS:\s+(\d+)/)[1])
}
function cpu() {
  const fields = readFileSync('/proc/' + app.pid + '/stat', 'utf8').split(' ')
  return Number(fields[13]) + Number(fields[14])
}
const records = []
async function measure(name, body, count, status, chunked = false) {
  const baseline = rss()
  let peak = baseline
  const timer = setInterval(() => { peak = Math.max(peak, rss()) }, 5)
  const ticks = cpu()
  const start = performance.now()
  try {
    const uploads = Promise.all(Array.from({ length: count }, () => call(preview, body, status, chunked)))
    const readStart = performance.now()
    await call(prefix + 'variables')
    const readMs = performance.now() - readStart
    const results = await uploads
    peak = Math.max(peak, rss())
    const sample = { name, count, status, chunked, baseline, peak, delta: peak - baseline, readMs,
      elapsedMs: performance.now() - start, cpuTicks: cpu() - ticks, wireBytes: body.length, sha256: sha(body) }
    records.push(sample)
    console.log('RSS ' + JSON.stringify(sample))
    return results[0]
  } finally {
    clearInterval(timer)
  }
}
try {
  await start()
  await call('/api/v1/auth/login', JSON.stringify({ username: 'tester', password }))
  await call('/api/v1/folders', '{"name":"lab"}')
  await call('/api/v1/folders/1/collections', '{"name":"lab"}')
  const rows = Array.from({ length: 1000 }, (_, i) => 'K' + i + '=' +
    (i < 16 ? marker.padEnd(65536, 'x') : '') + '\n').join('')
  const content = rows + '#' + 'z'.repeat(8 * mb - rows.length - 1)
  const body = Buffer.from(JSON.stringify({ mode, content }))
  const expanded = Buffer.from(body.toString().replaceAll('z', '\\u007a').padEnd(64 * mb, ' '))
  assert.equal(expanded.length, 64 * mb)
  for (let i = 0; i < 2; i++) {
    const plan = await measure('max', body, 1, 200)
    assert.equal(plan.summary.afterCount, 1000)
    const t = performance.now()
    const result = await call(prefix + 'import/apply', JSON.stringify({ mode, content, previewToken: plan.previewToken }))
    assert.equal(result.changed, i === 0)
    console.log('APPLY ' + JSON.stringify({ changed: result.changed, elapsedMs: performance.now() - t }))
    await measure('expanded', expanded, 1, 200, true)
    await measure('concurrent', expanded, 2, 200)
    await measure('wire-over', Buffer.concat([expanded, Buffer.of(32)]), 1, 413, true)
    await measure('decoded-over', Buffer.from(JSON.stringify({ mode, content: content + 'z' })), 1, 413)
    await measure('malformed', Buffer.from('{'), 1, 400)
  }
  const valid = await call(preview, body)
  const old = JSON.stringify({ mode, content, previewToken: valid.previewToken })
  for (const file of readdirSync(data)) {
    assert.ok(!readFileSync(data + '/' + file).includes(marker))
  }
  app.kill()
  await exited
  await start()
  await call(prefix + 'import/apply', old, 400)
  assert.equal((await call(preview, body)).hasChanges, false)
  assert.equal((await call(prefix + 'variables')).length, 1000)
  console.log('PERSIST ' + JSON.stringify({ startupMs, databaseBytes: statSync(data + '/envshelf.db').size,
    decodedBytes: content.length, samples: records.length }))
} finally {
  app?.kill()
  await exited
}
