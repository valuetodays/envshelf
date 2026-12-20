import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { parseConfig } from '../src/config.mjs'
import { probe } from '../src/probe.mjs'

const login = '<h2>EnvShelf</h2><form><h1>Sign in</h1><label>Username<input></label><label>Password<input type="password"></label><button>Sign in</button></form>'
async function fixture(handler, task) {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const target = 'http://127.0.0.1:' + server.address().port
  try {
    return await task(target)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
}

function config(url) {
  return parseConfig(['--target', url, '--channel', 'chrome', '--timeout-ms', '5000'])
}

test('real Chrome: login page visible without form submission', { timeout: 30000 }, async () => {
  const methods = []
  await fixture((req, res) => {
    methods.push(req.method)
    res.setHeader('Content-Type', 'text/html')
    res.end(login)
  }, async url => {
    const result = await probe(config(url))
    assert.equal(result.code, 'OK')
    assert.equal(result.status, 'PASS')
  })
  assert.ok(methods.length > 0)
  assert.ok(methods.every(method => method === 'GET'))
})

test('real Chrome: reject HTTP error and unrelated page', { timeout: 30000 }, async () => {
  await fixture((req, res) => {
    res.statusCode = 503
    res.end('unavailable')
  }, async url => {
    assert.equal((await probe(config(url))).code, 'HTTP_FAILURE')
  })
  await fixture((req, res) => {
    res.setHeader('Content-Type', 'text/html')
    res.end('<h1>Other application</h1>')
  }, async url => {
    assert.equal((await probe(config(url))).code, 'LOGIN_PAGE_NOT_FOUND')
  })
})

test('real Chrome: block mutating requests and reject the probe', { timeout: 30000 }, async () => {
  const methods = []
  await fixture((req, res) => {
    methods.push(req.method)
    res.setHeader('Content-Type', 'text/html')
    // The synthetic page deliberately attempts a POST before showing the form.
    res.end('<body><script>fetch("/mutate",{method:"POST"}).catch(()=>{}).finally(()=>{document.body.innerHTML=' + JSON.stringify(login) + '})</script></body>')
  }, async url => {
    const result = await probe(config(url))
    assert.equal(result.code, 'REQUEST_BLOCKED')
    assert.equal(result.status, 'FAIL')
  })
  assert.ok(!methods.includes('POST'))
})

test('real Chrome: reject cross-origin final navigation even if it resembles EnvShelf', { timeout: 30000 }, async () => {
  await fixture((req, res) => {
    res.setHeader('Content-Type', 'text/html')
    res.end(login)
  }, async other => {
    await fixture((req, res) => {
      res.writeHead(302, { Location: other })
      res.end()
    }, async url => {
      const result = await probe(config(url))
      assert.equal(result.status, 'FAIL')
      assert.ok(['TARGET_MISMATCH', 'REQUEST_BLOCKED', 'NAVIGATION_FAILED'].includes(result.code))
    })
  })
})
