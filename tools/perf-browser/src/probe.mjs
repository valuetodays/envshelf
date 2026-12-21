import { performance } from 'node:perf_hooks'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { ProbeError } from './config.mjs'
import { runSession, sessionRequest } from './session.mjs'
import { assertFixture, assertDeployment, workspaceRequest } from './ownership.mjs'
import { runWorkspace } from './workspace.mjs'
import { observeNetwork } from './network.mjs'
import { scenarioPlan, actionPacer } from './scenario.mjs'

export function allowedRequest(url, method, origin) {
  try {
    return new URL(url).origin === origin && ['GET', 'HEAD', 'OPTIONS'].includes(method)
  } catch {
    return false
  }
}

export async function probe(config, { launch = options => chromium.launch(options), emit = () => {}, session = false, workspaceJournal, scenario, deploymentGrant } = {}) {
  if (scenario !== undefined && workspaceJournal === undefined) {
    throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
  }
  const plan = scenarioPlan(scenario)
  if (workspaceJournal !== undefined) {
    if (deploymentGrant === undefined) {
      assertFixture(config, workspaceJournal)
    } else {
      assertDeployment(config, workspaceJournal, deploymentGrant)
    }
    if (!session) {
      throw new ProbeError('WORKSPACE_SESSION_REQUIRED')
    }
  }
  const runId = randomUUID()
  const startedAt = new Date().toISOString()
  const started = performance.now()
  emit({ event: 'START', runId, startedAt, mode: config.headless ? 'headless' : 'headed', scenario: workspaceJournal ? (deploymentGrant ? 'workspace_deployment' : 'workspace_fixture') : session ? 'session' : 'probe' })
  if (workspaceJournal !== undefined) {
    emit({ event: 'SCENARIO_PLAN', runId, ...plan })
  }
  const beforeAction = actionPacer(plan.paceMs)
  let actionIndex = 0
  let browser
  let context
  let finishNetwork
  let status = 'FAIL'
  let code = 'BROWSER_LAUNCH_FAILED'
  let blocked = false
  let pageFault = false
  let permitted = null
  const authAttempts = new Set()
  try {
    browser = await launch({ headless: config.headless, channel: config.channel, timeout: config.timeoutMs })
    code = 'BROWSER_CONTEXT_FAILED'
    context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: workspaceJournal !== undefined })
    if (workspaceJournal !== undefined) {
      finishNetwork = observeNetwork(context, config.origin)
    }
    await context.route('**/*', async route => {
      const request = route.request()
      if (session && !blocked && !pageFault && !authAttempts.has(permitted) && (sessionRequest(request.url(), request.method(), config.origin, permitted) ||
          (workspaceJournal && workspaceRequest(request, config.origin, permitted)))) {
        authAttempts.add(permitted)
        // Never follow credential-bearing redirects. Only the actual browser UI generates this POST.
        try {
          const response = await route.fetch({ maxRedirects: 0, maxRetries: 0, timeout: config.timeoutMs })
          try {
            if (response.status() >= 300 && response.status() < 400) {
              blocked = true
              await route.abort('blockedbyclient')
            } else {
              await route.fulfill({ response })
            }
          } finally {
            await response.dispose()
          }
        } catch {
          blocked = true
          await route.abort('failed').catch(() => {})
        }
        return
      }
      if ((workspaceJournal && /^\/api\/v1\/collections\/[^/]+\/export\/?$/.test(new URL(request.url()).pathname)) ||
          !allowedRequest(request.url(), request.method(), config.origin)) {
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
    if (session) {
      const controls = {
        permit: action => { permitted = action },
        beforeAction,
        record: event => emit({ ...event, runId,
          ...(event.event === 'ACTION' ? { actionIndex: ++actionIndex } : {}) }),
        verifySafe: () => {
          if (blocked || pageFault) {
            throw new ProbeError(blocked ? 'REQUEST_BLOCKED' : 'PAGE_ERROR')
          }
        },
      }
      await runSession(page, config, {
        ...controls,
        work: workspaceJournal ? async () => {
          code = 'WORKSPACE_FAILED'
          await runWorkspace(page, config, { ...controls, runId, journalPath: workspaceJournal, plan })
        } : undefined,
      })
    }
    code = 'OK'
    status = 'PASS'
  } catch (error) {
    if (blocked) {
      code = 'REQUEST_BLOCKED'
    } else if (error instanceof ProbeError) {
      code = error.code
    }
  } finally {
    // Explicitly close both resources, even if the probe or context close failed.
    try {
      await context?.close()
    } catch {
      status = 'FAIL'
      code = 'CLEANUP_FAILED'
    }
    if (finishNetwork) {
      emit({ event: 'NETWORK', runId, ...finishNetwork() })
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
