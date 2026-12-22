import { performance } from 'node:perf_hooks'
import { ProbeError } from './config.mjs'

export const authPath = action => '/api/v1/auth/' + action

export function sessionRequest(url, method, origin, action) {
  try {
    const parsed = new URL(url)
    return parsed.origin === origin && method === 'POST' &&
      ['login', 'logout'].includes(action) && parsed.pathname === authPath(action) && !parsed.search
  } catch {
    return false
  }
}

function checkOrigin(page, config) {
  if (new URL(page.url()).origin !== config.origin) {
    throw new ProbeError('TARGET_MISMATCH')
  }
}

async function responseFor(page, config, action, trigger) {
  const [response] = await Promise.all([
    page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.origin === config.origin && url.pathname === authPath(action) &&
        response.request().method() === (action === 'me' ? 'GET' : 'POST')
    }, { timeout: config.timeoutMs }),
    trigger(),
  ])
  if (response.status() === 429) {
    throw new ProbeError('RATE_LIMITED')
  }
  const expected = action === 'logout' ? 204 : 200
  if (response.status() !== expected) {
    throw new ProbeError(action === 'login' ? 'LOGIN_REJECTED' : action === 'logout' ? 'LOGOUT_REJECTED' : 'SESSION_INVALID')
  }
}

export async function runSession(page, config, { permit, record, verifySafe, work, beforeAction = async () => {}, login = true, reload = true, logout = true }) {
  const visible = { state: 'visible', timeout: config.timeoutMs }
  const identity = page.getByTestId('signed-in-user')
  const signIn = page.getByRole('button', { name: 'Sign in', exact: true })
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true })

  async function action(name, fallback, task) {
    await beforeAction()
    const start = performance.now()
    const startedAt = new Date().toISOString()
    let code = fallback
    try {
      checkOrigin(page, config)
      verifySafe()
      await task()
      checkOrigin(page, config)
      verifySafe()
      code = 'OK'
    } catch (error) {
      if (error instanceof ProbeError) {
        code = error.code
      }
      throw new ProbeError(code)
    } finally {
      permit(null)
      record({ event: 'ACTION', action: name, startedAt, endedAt: new Date().toISOString(),
        elapsedMs: Math.round(performance.now() - start), status: code === 'OK' ? 'PASS' : 'FAIL', code })
    }
  }

  async function verifyIdentity() {
    await identity.waitFor(visible)
    if (await identity.innerText({ timeout: config.timeoutMs }) !== config.username) {
      throw new ProbeError('IDENTITY_MISMATCH')
    }
    await signOut.waitFor(visible)
    // The shell renders before the paginated project read settles. Wait for
    // the sidebar result (including an empty account) before any navigation.
    const workspace = page.locator('.workspace')
    await workspace.locator('aside .branch, aside > p, .feedback [role="alert"]').first().waitFor(visible)
    if (await workspace.locator('.feedback [role="alert"]').isVisible()) {
      throw new ProbeError('PROJECTS_LOAD_FAILED')
    }
  }

  if (login) {
    await action('login', 'LOGIN_FAILED', async () => {
      await page.getByLabel('Username', { exact: true }).fill(config.username, { timeout: config.timeoutMs })
      await page.getByLabel('Password', { exact: true }).fill(config.password, { timeout: config.timeoutMs })
      checkOrigin(page, config)
      verifySafe()
      permit('login')
      await responseFor(page, config, 'login', () => signIn.click({ timeout: config.timeoutMs }))
      await verifyIdentity()
    })
  } else {
    checkOrigin(page, config)
    verifySafe()
    await verifyIdentity()
  }

  if (reload) {
    await action('session_reload', 'SESSION_INVALID', async () => {
      await responseFor(page, config, 'me', () => page.reload({ waitUntil: 'domcontentloaded', timeout: config.timeoutMs }))
      await verifyIdentity()
    })
  }

  if (work) {
    await work()
  }

  if (!logout) {
    return
  }

  await action('logout', 'LOGOUT_FAILED', async () => {
    permit('logout')
    await responseFor(page, config, 'logout', () => signOut.click({ timeout: config.timeoutMs }))
    await signIn.waitFor(visible)
    await identity.waitFor({ state: 'hidden', timeout: config.timeoutMs })
  })

  await action('signed_out_reload', 'SIGNOUT_NOT_VERIFIED', async () => {
    const [response] = await Promise.all([
      page.waitForResponse(response => {
        const url = new URL(response.url())
        return url.origin === config.origin && url.pathname === authPath('me') && response.request().method() === 'GET'
      }, { timeout: config.timeoutMs }),
      page.reload({ waitUntil: 'domcontentloaded', timeout: config.timeoutMs }),
    ])
    if (response.status() !== 401) {
      throw new ProbeError('SIGNOUT_NOT_VERIFIED')
    }
    await signIn.waitFor(visible)
    await identity.waitFor({ state: 'hidden', timeout: config.timeoutMs })
  })
}
