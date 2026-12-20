import { performance } from 'node:perf_hooks'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { ProbeError } from './config.mjs'

export function allowedRequest(url, method, origin) {
  try {
    return new URL(url).origin === origin && ['GET', 'HEAD', 'OPTIONS'].includes(method)
  } catch {
    return false
  }
}

export async function probe(config, { launch = options => chromium.launch(options), emit = () => {} } = {}) {
  const runId = randomUUID()
  const startedAt = new Date().toISOString()
  const started = performance.now()
  emit({ event: 'START', runId, startedAt, mode: config.headless ? 'headless' : 'headed' })
  let browser
  let context
  let status = 'FAIL'
  let code = 'BROWSER_LAUNCH_FAILED'
  let blocked = false
  let pageFault = false
  try {
    browser = await launch({ headless: config.headless, channel: config.channel, timeout: config.timeoutMs })
    code = 'BROWSER_CONTEXT_FAILED'
    context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false })
    await context.route('**/*', async route => {
      if (!allowedRequest(route.request().url(), route.request().method(), config.origin)) {
        blocked = true
        await route.abort('blockedbyclient')
        return
      }
      await route.continue()
    })
    await context.routeWebSocket('**/*', async socket => {
      blocked = true
      await socket.close()
    })
    const page = await context.newPage()
    page.on('pageerror', () => { pageFault = true })
    code = 'NAVIGATION_FAILED'
    const response = await page.goto(config.target, { waitUntil: 'domcontentloaded', timeout: config.timeoutMs })
    if (!response || !response.ok()) {
      throw new ProbeError('HTTP_FAILURE')
    }
    if (new URL(page.url()).origin !== config.origin) {
      throw new ProbeError('TARGET_MISMATCH')
    }
    code = 'LOGIN_PAGE_NOT_FOUND'
    const options = { state: 'visible', timeout: config.timeoutMs }
    await Promise.all([
      page.getByText('EnvShelf', { exact: true }).waitFor(options),
      page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor(options),
      page.getByLabel('Username', { exact: true }).waitFor(options),
      page.getByLabel('Password', { exact: true }).waitFor(options),
      page.getByRole('button', { name: 'Sign in', exact: true }).waitFor(options),
    ])
    if (new URL(page.url()).origin !== config.origin) {
      throw new ProbeError('TARGET_MISMATCH')
    }
    if (blocked || pageFault) {
      throw new ProbeError(blocked ? 'REQUEST_BLOCKED' : 'PAGE_ERROR')
    }
    code = 'OK'
    status = 'PASS'
  } catch (error) {
    if (error instanceof ProbeError) {
      code = error.code
    } else if (blocked) {
      code = 'REQUEST_BLOCKED'
    }
  } finally {
    // Explicitly close both resources, even if the probe or context close failed.
    try {
      await context?.close()
    } catch {
      status = 'FAIL'
      code = 'CLEANUP_FAILED'
    }
    try {
      await browser?.close()
    } catch {
      status = 'FAIL'
      code = 'CLEANUP_FAILED'
    }
  }
  const result = {
    event: 'END', runId, startedAt, endedAt: new Date().toISOString(),
    elapsedMs: Math.round(performance.now() - started), status, code,
  }
  emit(result)
  return result
}
