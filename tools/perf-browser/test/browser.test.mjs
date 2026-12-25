import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { parseConfig } from '../src/config.mjs'
import { probe } from '../src/probe.mjs'
import { chromium } from 'playwright-core'
import { hasExpectedMaskedRows, hasExpectedMaskedSelection } from '../src/usage-common.mjs'
import { hasExpectedComparisonRows } from '../src/comparison.mjs'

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

// Use the driver's normal bounded 15-second phase budget. A cold hosted
// runner can take more than five seconds to launch Chrome before any UI work.
function config(url) {
  return parseConfig(['--target', url, '--channel', 'chrome'])
}

test('real Chrome: login page visible without form submission', { timeout: 90000 }, async () => {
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

test('real Chrome: reject HTTP error and unrelated page', { timeout: 90000 }, async () => {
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

test('real Chrome: block mutating requests and reject the probe', { timeout: 90000 }, async () => {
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

test('real Chrome: reject cross-origin final navigation even if it resembles EnvShelf', { timeout: 90000 }, async () => {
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

const fixtureUser = 'synthetic-user'
const fixturePassword = ' Aa1 fixture password '
const authHtml = `<h2>EnvShelf</h2><div id="screen"></div><script>
const screen = document.getElementById('screen')
function signedOut() {
  screen.innerHTML = '<form><h1>Sign in</h1><label>Username<input name="username"></label><label>Password<input name="password" type="password"></label><button>Sign in</button></form>'
  screen.querySelector('form').onsubmit = async e => {
    e.preventDefault()
    const r = await fetch('/api/v1/auth/login', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(Object.fromEntries(new FormData(e.target)))})
    if(r.ok) {
      signedIn(await r.json())
    }
  }
}
function signedIn(user) {
  screen.innerHTML = '<span data-testid="signed-in-user"></span><button>Sign out</button>'
  screen.querySelector('span').textContent = user.username
  screen.insertAdjacentHTML('beforeend', '<div class="workspace"><aside></aside><div class="feedback"></div></div>')
  fetch('/api/v1/folders').then(async response => {
    const rows = await response.json()
    if (!response.ok) {
      screen.querySelector('.feedback').innerHTML = '<p role="alert">Load failed</p>'
      return
    }
    screen.querySelector('aside').innerHTML = rows.length ? '<button class="branch">A</button>' : '<p>No projects</p>'
  })
  screen.querySelector('button').onclick = async () => {
    const r = await fetch('/api/v1/auth/logout', {method:'POST'})
    if(r.ok) {
      signedOut()
    }
  }
}
fetch('/api/v1/auth/me').then(async r => {
  if(r.ok) {
    signedIn(await r.json())
  } else {
    signedOut()
  }
})
</script>`

async function authFixture(task, { reject = 0, redirect = null, keepSession = false, projectStatus = 200 } = {}) {
  let active = false
  const calls = []
  await fixture(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/api/v1/folders') {
      res.writeHead(projectStatus)
      res.flushHeaders()
      await new Promise(resolve => setTimeout(resolve, 350))
      calls.push('projects')
      res.end(calls.filter(call => call === 'projects').length === 1 ? '[]' : '[{}]')
    } else if (req.url === '/api/v1/auth/me') {
      calls.push('me')
      res.statusCode = active && req.headers.cookie?.includes('fixture=active') ? 200 : 401
      res.end(JSON.stringify({ username: fixtureUser }))
    } else if (req.url === '/api/v1/auth/login' && req.method === 'POST') {
      calls.push('login')
      const body = []
      for await (const chunk of req) {
        body.push(chunk)
      }
      const supplied = JSON.parse(Buffer.concat(body))
      if (redirect) {
        res.writeHead(307, { Location: redirect })
        res.end()
      } else if (reject || supplied.username !== fixtureUser || supplied.password !== fixturePassword) {
        res.statusCode = reject || 401
        res.end('{}')
      } else {
        active = true
        res.setHeader('Set-Cookie', 'fixture=active; Path=/; HttpOnly; SameSite=Strict')
        res.end(JSON.stringify({ username: fixtureUser }))
      }
    } else if (req.url === '/api/v1/auth/logout' && req.method === 'POST') {
      calls.push('logout')
      if (!keepSession) {
        active = false
        res.setHeader('Set-Cookie', 'fixture=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict')
      }
      res.statusCode = 204
      res.end()
    } else {
      res.setHeader('Content-Type', 'text/html')
      res.end(authHtml)
    }
  }, async url => {
    const { parseSessionConfig } = await import('../src/config.mjs')
    const opts = parseSessionConfig(['--target', url, '--channel', 'chrome'], {
      ENVSHELF_PERF_USERNAME: fixtureUser, ENVSHELF_PERF_PASSWORD: fixturePassword,
    })
    const events = []
    const result = await probe(opts, { session: true, emit: event => events.push(event) })
    assert.ok(!JSON.stringify(events).includes(fixtureUser))
    assert.ok(!JSON.stringify(events).includes(fixturePassword))
    await task(result, calls, events)
  })
}

test('real Chrome: sign in, restore session, sign out and prove session gone', { timeout: 90000 }, async () => {
  await authFixture((result, calls, events) => {
    assert.equal(result.code, 'OK')
    assert.deepEqual(calls, ['me', 'login', 'projects', 'me', 'projects', 'logout', 'me'])
    assert.equal(events.filter(e => e.event === 'ACTION' && e.status === 'PASS').length, 4)
  })
})

test('real Chrome: rejected and rate-limited login never retry', { timeout: 90000 }, async () => {
  for (const [reject, expected] of [[401, 'LOGIN_REJECTED'], [429, 'RATE_LIMITED']]) {
    await authFixture((result, calls) => {
      assert.equal(result.code, expected)
      assert.deepEqual(calls, ['me', 'login'])
    }, { reject })
  }
})

test('real Chrome: credential POST redirect never reaches other origin', { timeout: 90000 }, async () => {
  let received = 0
  await fixture((req, res) => {
    received++
    res.end('unexpected')
  }, async other => {
    await authFixture((result, calls) => {
      assert.equal(result.code, 'REQUEST_BLOCKED')
      assert.deepEqual(calls, ['me', 'login'])
    }, { redirect: other })
  })
  assert.equal(received, 0)
})

test('real Chrome: reject logout that leaves session valid', { timeout: 90000 }, async () => {
  await authFixture((result, calls) => {
    assert.equal(result.code, 'SIGNOUT_NOT_VERIFIED')
    assert.deepEqual(calls, ['me', 'login', 'projects', 'me', 'projects', 'logout', 'me'])
  }, { keepSession: true })
})

test('real Chrome: a project error stops login before reload', { timeout: 90000 }, async () => {
  await authFixture((result, calls) => {
    assert.equal(result.code, 'PROJECTS_LOAD_FAILED')
    assert.deepEqual(calls, ['me', 'login', 'projects'])
  }, { projectStatus: 503 })
})


test('real Chrome: batched row assertions reject wrong identities, masks and comparison states', { timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', timeout: 15000 })
  try {
    const page = await browser.newPage()
    const items = Array.from({ length: 100 }, (_, index) => ({ key: 'PERF_' + index, id: index + 1 }))
    const variableTable = '<div class="workspace"><table><tbody>' +
      [...items].reverse().map(({ key, id }) => '<tr><td><input type="checkbox" aria-label="' + key +
        '" value="' + id + '"></td><td><code>' + key + '</code></td><td><code>••••••••</code></td></tr>').join('') +
      '</tbody></table></div>'
    await page.setContent(variableTable)
    assert.equal(await page.evaluate(hasExpectedMaskedRows, items), true)
    for (const [selector, change] of [
      ['tbody tr', 'duplicate'], ['tbody tr', 'remove'], ['tbody tr', 'hide'],
      ['input[type=checkbox]', 'wrong-id'], ['input[type=checkbox]', 'wrong-key'],
      ['input[type=checkbox]', 'label-override'], ['td:nth-child(3) code', 'unmask'],
      ['td:nth-child(3) code', 'hide'],
    ]) {
      await page.setContent(variableTable)
      await page.locator(selector).first().evaluate((node, change) => {
        switch (change) {
          case 'duplicate': node.parentElement.appendChild(node.cloneNode(true)); break
          case 'remove': node.remove(); break
          case 'hide': node.style.display = 'none'; break
          case 'wrong-id': node.value = '9999'; break
          case 'wrong-key': node.setAttribute('aria-label', 'FOREIGN'); break
          case 'label-override': node.setAttribute('aria-labelledby', 'other'); break
          case 'unmask': node.textContent = 'synthetic-unmasked'; break
        }
      }, change)
      assert.equal(await page.evaluate(hasExpectedMaskedRows, items), false, change)
    }
    const rows = [
      { key: 'A', ids: [1, 2], missing: false, different: false },
      { key: 'B', ids: [3, 4], missing: false, different: true },
      { key: 'C', ids: [5, 0], missing: true, different: false },
    ]
    const names = ['dev', 'test']
    const comparisonTable = '<div class="workspace"><section class="comparison"><table><tbody>' +
      rows.map(row => '<tr><td><code>' + row.key + '</code></td>' + row.ids.map((id, index) => id ?
        '<td><code>••••••••</code><button aria-label="Reveal ' + row.key + ' in ' + names[index] + '">Reveal</button></td>' :
        '<td><span class="missing-value">Missing</span></td>').join('') +
        '<td>' + (row.missing ? 'Missing' : row.different ? 'Value differs' : 'Same') + '</td></tr>').join('') +
      '</tbody></table></section></div>'
    await page.setContent(comparisonTable)
    assert.equal(await page.evaluate(hasExpectedComparisonRows, { rows, names }), true)
    for (const [selector, change] of [['tbody tr', 'hide'], ['tbody tr', 'duplicate'], ['td:nth-child(4)', 'wrong-status'],
      ['td:nth-child(2) code', 'unmask'], ['button', 'wrong-reveal'], ['.missing-value', 'wrong-missing'],
      ['.missing-value', 'extra-button']]) {
      await page.setContent(comparisonTable)
      await page.locator(selector).first().evaluate((node, change) => {
        switch (change) {
          case 'hide': node.style.visibility = 'hidden'; break
          case 'duplicate': node.parentElement.appendChild(node.cloneNode(true)); break
          case 'wrong-status': node.textContent = 'Value differs'; break
          case 'unmask': node.textContent = 'synthetic-unmasked'; break
          case 'wrong-reveal': node.setAttribute('aria-label', 'Reveal foreign'); break
          case 'wrong-missing': node.textContent = 'Same'; break
          case 'extra-button': node.parentElement.appendChild(document.createElement('button')); break
        }
      }, change)
      assert.equal(await page.evaluate(hasExpectedComparisonRows, { rows, names }), false, change)
    }
  } finally {
    await browser.close()
  }
})

test('real Chrome: batched masked selection rejects mismatched ownership and UI state', { timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', timeout: 15000 })
  try {
    const page = await browser.newPage()
    const expected = { projectId: 11, projectName: 'perf-owned', environmentId: 22, environmentName: 'dev', id: 33, key: 'PERF_OWNED' }
    const html = '<div class="workspace"><aside><button class="branch" aria-current="true"><span>perf-owned</span></button>' +
      '<button class="branch" aria-current="false"><span>foreign</span></button></aside>' +
      '<section class="project-header"><h2>perf-owned</h2><nav>' +
      '<button class="environment-tab" aria-current="true"><span>dev</span><small>1</small></button>' +
      '<button class="environment-tab" aria-current="false"><span>test</span><small>1</small></button></nav></section>' +
      '<table><tbody><tr><td><input type="checkbox" aria-label="PERF_OWNED" value="33"></td>' +
      '<td><code>PERF_OWNED</code></td><td><code>••••••••</code></td></tr>' +
      '<tr><td><input type="checkbox" aria-label="OTHER" value="34"></td><td><code>OTHER</code></td>' +
      '<td><code>••••••••</code></td></tr></tbody></table></div>'
    await fixture((req, res) => {
      res.setHeader('Content-Type', 'text/html')
      res.end(html)
    }, async url => {
      await page.goto(url)
      async function reset() {
        await page.setContent(html)
        await page.evaluate(() => {
          sessionStorage.clear()
          sessionStorage.setItem('envshelf.selection.synthetic', JSON.stringify([11, 22]))
        })
      }
      await reset()
      assert.equal(await page.evaluate(hasExpectedMaskedSelection, expected), true)
      const cases = [
        ['.branch', 'not-current'], ['.branch', 'duplicate'], ['.branch span', 'hide'],
        ['.environment-tab', 'not-current'], ['.environment-tab', 'duplicate'], ['.environment-tab span', 'wrong-text'],
        ['.project-header h2', 'wrong-text'], ['.project-header h2', 'label-override'],
        ['tbody tr', 'duplicate'], ['tbody tr', 'hide'], ['input[type=checkbox]', 'wrong-id'],
        ['input[type=checkbox]', 'wrong-key'], ['input[type=checkbox]', 'label-override'],
        ['td:nth-child(3) code', 'wrong-text'], ['td:nth-child(3) code', 'hide'],
      ]
      for (const [selector, change] of cases) {
        await reset()
        await page.locator(selector).first().evaluate((node, change) => {
          switch (change) {
            case 'not-current': node.setAttribute('aria-current', 'false'); break
            case 'duplicate': node.parentElement.appendChild(node.cloneNode(true)); break
            case 'hide': node.style.visibility = 'hidden'; break
            case 'wrong-text': node.textContent = 'foreign'; break
            case 'wrong-id': node.value = '999'; break
            case 'wrong-key': node.setAttribute('aria-label', 'FOREIGN'); break
            case 'label-override': node.setAttribute('aria-labelledby', 'other'); break
          }
        }, change)
        assert.equal(await page.evaluate(hasExpectedMaskedSelection, expected), false, selector + ': ' + change)
      }
      for (const selection of ['[99,22]', '[11,99]', '[11,22,33]', 'invalid', null]) {
        await reset()
        await page.evaluate(value => {
          if (value === null) {
            sessionStorage.setItem('envshelf.selection.other', '[11,22]')
          } else {
            sessionStorage.setItem('envshelf.selection.synthetic', value)
          }
        }, selection)
        assert.equal(await page.evaluate(hasExpectedMaskedSelection, expected), false)
      }
      await reset()
      const handle = await page.waitForFunction(hasExpectedMaskedSelection, expected, { timeout: 1000 })
      await handle.dispose()
    })
  } finally {
    await browser.close()
  }
})
