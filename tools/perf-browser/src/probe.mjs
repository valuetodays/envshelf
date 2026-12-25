import { performance } from 'node:perf_hooks'
import { createHash, randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { ProbeError } from './config.mjs'
import { runSession, sessionRequest } from './session.mjs'
import { assertFixture, assertDeployment, workspaceRequest } from './ownership.mjs'
import { runWorkspace } from './workspace.mjs'
import { observeNetwork, observeUsageNetwork } from './network.mjs'
import { summarizeUsageNetwork } from './usage-network.mjs'
import { scenarioPlan, actionPacer } from './scenario.mjs'
import { runUsageSessionCohort } from './usage-session-cohort.mjs'
import { runUsageOwnedCohort } from './usage-owned-cohort.mjs'
import { runUsageMeasuredCohort, runLargeUsageMeasuredCohort, runU01MeasuredCohort } from './usage-measured-cohort.mjs'
import { compileU01Manifest } from './u01-manifest.mjs'
import { resolve } from 'node:path'

export function allowedRequest(url, method, origin) {
  try {
    return new URL(url).origin === origin && ['GET', 'HEAD', 'OPTIONS'].includes(method)
  } catch {
    return false
  }
}

export async function probe(config, inputs = {}) {
  return runProbe(config, inputs)
}

// The new fixture path is intentionally not exposed through deployment or the
// persistent-workload CLI. Only a disposable loopback session is eligible.
export async function probeUsageFixture(config, inputs) {
  return usageProbe(config, inputs, 'fixture')
}

// Fixed larger correctness case; no measured schedule or caller-selected size.
export async function probeLargeUsageFixture(config, inputs) {
  return usageProbe(config, inputs, 'large-fixture')
}

export async function probeUsageSchedule(config, inputs) {
  return usageProbe(config, inputs, 'schedule')
}

// Fixed larger serial schedule; still only a disposable loopback fixture.
export async function probeLargeUsageSchedule(config, inputs) {
  return usageProbe(config, inputs, 'large-schedule')
}

function assertUsageCohortConfigs(configs, count = 5) {
  if (!Array.isArray(configs) || configs.length !== count) {
    throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
  }
  const usernames = new Set()
  const origin = configs[0]?.origin
  for (const config of configs) {
    if (!config || typeof config.origin !== 'string' || config.origin !== origin ||
        config.target !== origin + '/' || typeof config.username !== 'string' ||
        !config.username || typeof config.password !== 'string' || !config.password) {
      throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
    }
    try {
      const url = new URL(config.origin)
      if (!['http:', 'https:'].includes(url.protocol) || url.origin !== config.origin) {
        throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
      }
      assertFixture(config, 'session-cohort')
    } catch {
      throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
    }
    const name = config.username.toLowerCase()
    if (usernames.has(name)) {
      throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
    }
    usernames.add(name)
  }
}

// Closed, read-only apart from sign-in/out, disposable loopback preflight.
export async function probeUsageSessionCohort(configs, inputs = {}) {
  if (!inputs || Object.getPrototypeOf(inputs) !== Object.prototype ||
      Object.keys(inputs).some(key => key !== 'emit') ||
      (inputs.emit !== undefined && typeof inputs.emit !== 'function')) {
    throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
  }
  assertUsageCohortConfigs(configs)
  return runUsageSessionCohort((worker, join) => runProbe(configs[worker - 1], {
    session: true, emit: event => inputs.emit?.({ ...event, worker }),
  }, undefined, false, join))
}

// Fixed five-worker, 10-variable fixture coexistence check. No schedule,
// clipboard, deployment grant, caller-selected size or CLI.
export async function probeUsageOwnedCohort(configs, inputs) {
  return probeFixtureCohort(configs, inputs, 'cohort-fixture', runUsageOwnedCohort)
}

// Fixed measured correctness profile on five independent disposable browsers.
export async function probeUsageMeasuredCohort(configs, inputs) {
  return probeFixtureCohort(configs, inputs, 'cohort-schedule', runUsageMeasuredCohort)
}

// Separate fixed scale leg; caller cannot override size or admission limit.
export async function probeLargeUsageMeasuredCohort(configs, inputs) {
  return probeFixtureCohort(configs, inputs, 'large-cohort-schedule', runLargeUsageMeasuredCohort)
}

// Internal disposable fixture only: never a CLI/deployment entry or proof of
// target image, volume, monitoring or calibration identity. Bind the manifest
// to the actual canonical loopback origin before browser launch.
export async function probeU01FixtureCohort(configs, input, inputs) {
  const manifest = compileU01Manifest(input)
  const count = manifest.plan.config.workers
  assertUsageCohortConfigs(configs, count)
  const pinned = configs.map(config => Object.freeze({ ...config }))
  assertUsageCohortConfigs(pinned, count)
  if (createHash('sha256').update(pinned[0].origin).digest('hex') !== manifest.target.originSha256) {
    throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
  }
  return probeFixtureCohort(pinned, inputs, 'u01-cohort-schedule',
    runWorker => runU01MeasuredCohort(input, runWorker), manifest.plan)
}

async function probeFixtureCohort(configs, inputs, mode, coordinate, u01Plan) {
  const count = u01Plan?.config.workers ?? 5
  if (!inputs || Object.getPrototypeOf(inputs) !== Object.prototype ||
      Object.keys(inputs).some(key => !['journals', 'emit'].includes(key)) ||
      (inputs.emit !== undefined && typeof inputs.emit !== 'function') ||
      !Array.isArray(inputs.journals) || inputs.journals.length !== count ||
      [...inputs.journals].some(path => typeof path !== 'string' || !path.trim())) {
    throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
  }
  const journals = inputs.journals.map(path => resolve(path))
  if (new Set(journals.map(path => process.platform === 'win32' ? path.toLowerCase() : path)).size !== count) {
    throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
  }
  assertUsageCohortConfigs(configs, count)
  return coordinate((worker, fixtureCohort) => runProbe(configs[worker - 1], {
    session: true, workspaceJournal: journals[worker - 1],
    emit: event => inputs.emit?.({ ...event, worker }),
  }, undefined, mode, undefined, { ...fixtureCohort, worker, u01Plan }))
}

async function usageProbe(config, inputs, mode) {
  if (!config || typeof config !== 'object' || !inputs || Object.getPrototypeOf(inputs) !== Object.prototype ||
      typeof inputs.workspaceJournal !== 'string' || !inputs.workspaceJournal.trim() ||
      Object.keys(inputs).some(key => !['workspaceJournal', 'emit'].includes(key)) ||
      (inputs.emit !== undefined && typeof inputs.emit !== 'function') ||
      typeof config.username !== 'string' || typeof config.password !== 'string' ||
      config.target !== config.origin + '/') {
    throw new ProbeError('WORKSPACE_FIXTURE_REQUIRED')
  }
  assertFixture(config, inputs.workspaceJournal)
  return runProbe(config, { ...inputs, session: true }, undefined, mode)
}

async function runProbe(config, { launch = options => chromium.launch(options), emit = () => {}, session = false, workspaceJournal, scenario, deploymentGrant } = {}, shared, usageFixtureMode = false, sessionWork, fixtureCohort) {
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
  emit({ event: 'START', runId, startedAt, mode: config.headless ? 'headless' : 'headed', scenario: usageFixtureMode === 'u01-cohort-schedule' ? 'usage_u01_fixture_cohort' : usageFixtureMode === 'large-cohort-schedule' ? 'usage_large_measured_cohort' : usageFixtureMode === 'cohort-schedule' ? 'usage_measured_cohort' : fixtureCohort ? 'usage_owned_cohort' : sessionWork ? 'usage_session_cohort' : usageFixtureMode === 'large-schedule' ? 'usage_large_schedule' : usageFixtureMode === 'schedule' ? 'usage_schedule' : usageFixtureMode === 'large-fixture' ? 'usage_large_fixture' : usageFixtureMode ? 'usage_fixture' : workspaceJournal ? (deploymentGrant ? 'workspace_deployment' : 'workspace_fixture') : session ? 'session' : 'probe' })
  if (workspaceJournal !== undefined && !usageFixtureMode) {
    emit({ event: 'SCENARIO_PLAN', runId, ...plan })
  }
  const state = shared ?? newState()
  const beforeAction = state.beforeAction ?? actionPacer(plan.paceMs)
  state.beforeAction = beforeAction
  let actionIndex = 0
  let finishNetwork
  let measurement
  let networkEvidence
  let status = 'FAIL'
  let code = 'BROWSER_LAUNCH_FAILED'

  try {
    const fresh = !state.context
    state.authAttempts.clear()
    if (fresh) {
      state.browser = await launch({ headless: config.headless, channel: config.channel, timeout: config.timeoutMs })
      code = 'BROWSER_CONTEXT_FAILED'
      state.context = await state.browser.newContext({ serviceWorkers: 'block', acceptDownloads: workspaceJournal !== undefined })
      if (workspaceJournal !== undefined) {
        finishNetwork = observeNetwork(state.context, config.origin)
        if (['schedule', 'large-schedule', 'cohort-schedule', 'large-cohort-schedule', 'u01-cohort-schedule'].includes(usageFixtureMode)) {
          measurement = observeUsageNetwork(state.context, config.origin)
        }
      }
    } else if (workspaceJournal !== undefined) {
      finishNetwork = observeNetwork(state.context, config.origin)
    }
    if (fresh) {
      await state.context.route('**/*', async route => {
        const request = route.request()
        if (session && !state.blocked && !state.pageFault && !state.authAttempts.has(state.permitted) && (sessionRequest(request.url(), request.method(), config.origin, state.permitted) ||
            (workspaceJournal && workspaceRequest(request, config.origin, state.permitted)))) {
          state.authAttempts.add(state.permitted)
          // Never follow credential-bearing redirects. Only the actual browser UI generates this POST.
          try {
            const response = await route.fetch({ maxRedirects: 0, maxRetries: 0, timeout: config.timeoutMs })
            try {
              if (response.status() >= 300 && response.status() < 400) {
                state.blocked = true
                await route.abort('blockedbyclient')
              } else {
                await route.fulfill({ response })
              }
            } finally {
              await response.dispose()
            }
          } catch {
            state.blocked = true
            await route.abort('failed').catch(() => {})
          }
          return
        }
        if ((workspaceJournal && /^\/api\/v1\/collections\/[^/]+\/export\/?$/.test(new URL(request.url()).pathname)) ||
            !allowedRequest(request.url(), request.method(), config.origin)) {
          state.blocked = true
          await route.abort('blockedbyclient')
          return
        }
        await route.continue()
      })
      await state.context.routeWebSocket('**/*', async socket => {
        state.blocked = true
        await socket.close()
      })
      state.page = await state.context.newPage()
      const page = state.page
      page.on('pageerror', () => { state.pageFault = true })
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
      if (state.blocked || state.pageFault) {
        throw new ProbeError(state.blocked ? 'REQUEST_BLOCKED' : 'PAGE_ERROR')
      }
    }
    const page = state.page
    let usageOutcome
    if (session) {
      code = 'SESSION_INVALID'
      const controls = {
        permit: action => { state.permitted = action },
        beforeAction,
        record: event => emit({ ...event, runId,
          ...(event.event === 'ACTION' ? { actionIndex: ++actionIndex } : {}) }),
        verifySafe: () => {
          if (state.blocked || state.pageFault) {
            throw new ProbeError(state.blocked ? 'REQUEST_BLOCKED' : 'PAGE_ERROR')
          }
        },
      }
      await runSession(page, config, {
        ...controls,
        login: !shared || fresh,
        logout: !shared,
        work: workspaceJournal ? async () => {
          code = 'WORKSPACE_FAILED'
          usageOutcome = await runWorkspace(page, config, { ...controls, runId, journalPath: workspaceJournal, plan, usageFixtureMode, measurement, fixtureCohort })
        } : sessionWork ? () => sessionWork(() => runSession(page, config, {
          ...controls, login: false, logout: false,
        })) : undefined,
      })
    }
    // A safe incomplete schedule may clean and sign out, but cannot pass.
    // An ambiguous workspace failure already threw and requires recovery.
    if (usageOutcome?.status === 'FAIL') {
      throw new ProbeError('USAGE_SCHEDULE_FAILED')
    }
    if (measurement) {
      networkEvidence = summarizeUsageNetwork(measurement.finish())
      if (networkEvidence.status !== 'COMPLETE') {
        throw new ProbeError('USAGE_NETWORK_INCOMPLETE')
      }
      if (networkEvidence.summary.failed !== 0) {
        throw new ProbeError('USAGE_NETWORK_FAILURE')
      }
    }
    code = 'OK'
    status = 'PASS'
  } catch (error) {
    if (state.blocked) {
      code = 'REQUEST_BLOCKED'
    } else if (error instanceof ProbeError) {
      code = error.code
    }
  } finally {
    // Release per-cycle observer; persistent workers keep their context only between successful cycles.
    state.permitted = null
    if (measurement) {
      emit({ event: 'USAGE_NETWORK', runId, ...(networkEvidence ?? summarizeUsageNetwork(measurement.finish())) })
    }
    if (!shared) {
      try {
        await state.context?.close()
      } catch {
        status = 'FAIL'
        code = 'CLEANUP_FAILED'
      }
    }
    if (finishNetwork) {
      emit({ event: 'NETWORK', runId, ...finishNetwork() })
    }
    if (!shared) {
      try {
        await state.browser?.close()
      } catch {
        status = 'FAIL'
        code = 'CLEANUP_FAILED'
      }
    }
  }
  const result = {
    event: 'END', runId, startedAt, endedAt: new Date().toISOString(),
    elapsedMs: Math.round(performance.now() - started), status, code,
  }
  emit(result)
  return result
}

function newState() {
  return { blocked: false, pageFault: false, permitted: null, authAttempts: new Set() }
}

// One private context per worker. No cookie export, automatic re-login or
// reuse after a failed cycle. Each admitted cycle still has its own run ID,
// journal, exact mutation permits and network budget.
export function persistentProbe(config) {
  const state = newState()
  let failed = false
  let closed = false
  let busy = false
  return {
    async cycle(inputs) {
      if (failed || closed || busy || !inputs.workspaceJournal || !inputs.session) {
        throw new ProbeError('WORKSPACE_SESSION_REQUIRED')
      }
      busy = true
      try {
        const result = await runProbe(config, inputs, state)
        failed = result.status !== 'PASS'
        return result
      } catch (error) {
        failed = true
        throw error
      } finally {
        busy = false
      }
    },
    async close() {
      if (closed || busy) {
        throw new ProbeError('WORKSPACE_SESSION_REQUIRED')
      }
      closed = true
      const startedAt = new Date().toISOString()
      const start = performance.now()
      const actions = []
      let finishNetwork
  let measurement
      let status = 'FAIL'
      let code = 'LOGOUT_FAILED'
      try {
        if (!failed && state.page && !state.blocked && !state.pageFault) {
          finishNetwork = observeNetwork(state.context, config.origin)
          state.authAttempts.clear()
          await runSession(state.page, config, {
            login: false, reload: false,
            beforeAction: state.beforeAction,
            permit: action => { state.permitted = action },
            record: event => actions.push(event),
            verifySafe: () => {
              if (state.blocked || state.pageFault) {
                throw new ProbeError(state.blocked ? 'REQUEST_BLOCKED' : 'PAGE_ERROR')
              }
            },
          })
          status = 'PASS'
          code = 'OK'
        } else {
          // An ambiguous or failed cycle must not perform further writes.
          code = 'SESSION_FINALIZATION_SKIPPED'
        }
      } catch (error) {
        code = error instanceof ProbeError ? error.code : 'LOGOUT_FAILED'
      } finally {
        state.permitted = null
        try {
          await state.context?.close()
        } catch {
          status = 'FAIL'
          code = 'CLEANUP_FAILED'
        }
        try {
          await state.browser?.close()
        } catch {
          status = 'FAIL'
          code = 'CLEANUP_FAILED'
        }
      }
      return { startedAt, endedAt: new Date().toISOString(), elapsedMs: Math.round(performance.now() - start),
        status, code, actions, network: finishNetwork?.() ?? null }
    },
  }
}
