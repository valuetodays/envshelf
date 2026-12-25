import { performance } from 'node:perf_hooks'
import { ProbeError } from './config.mjs'
import { Ownership, openJournal, journalIntent, assertFixture } from './ownership.mjs'
import { runVariables } from './variables.mjs'
import { runTransfer } from './transfer.mjs'
import { runComparison } from './comparison.mjs'
import { runTokenActivity } from './token-activity.mjs'
import { executeScenario } from './scenario.mjs'
import { runUsageFixture } from './usage-fixture.mjs'

// Serialized by Playwright into the browser; keep this predicate self-contained.
export function hasExpectedSelection([projectId, allowedEnvironmentIds]) {
  const keys = Object.keys(sessionStorage).filter(key => key.startsWith('envshelf.selection.'))
  const ids = keys.length === 1 ? JSON.parse(sessionStorage.getItem(keys[0])) : null
  return Array.isArray(ids) && ids.length === 2 && ids[0] === projectId && allowedEnvironmentIds.includes(ids[1])
}

export async function runWorkspace(page, config, { permit, record, verifySafe, runId, journalPath, plan, beforeAction, usageFixtureMode = false, measurement, fixtureCohort }) {
  if (usageFixtureMode) {
    assertFixture(config, journalPath)
  }
  const ownership = new Ownership(fixtureCohort?.claim)
  const journal = await openJournal(journalPath, runId, config.origin)
  const root = page.locator('.workspace')
  const dialog = root.getByRole('dialog')
  const button = (name, scope = root) => scope.getByRole('button', { name, exact: true })
  const opts = { timeout: config.timeoutMs }
  const visible = { ...opts, state: 'visible' }
  const projectButton = name => root.locator('aside .branch').filter({ has: page.getByText(name, { exact: true }) })
  const environmentButton = name => root.locator('.environment-tab').filter({ has: page.getByText(name, { exact: true }) })
  const nameA = 'perf-' + runId + '-a'
  const nameB = 'perf-' + runId + '-b'

  function check(condition, code = 'OWNERSHIP_MISMATCH') {
    if (!condition) {
      throw new ProbeError(code)
    }
  }

  function safe() {
    check(new URL(page.url()).origin === config.origin, 'TARGET_MISMATCH')
    verifySafe()
  }

  async function ready() {
    await button('New project').waitFor(visible)
    await root.locator('.feedback p[role=status]').filter({ hasText: /^Loading/ }).waitFor({ ...opts, state: 'hidden' })
    safe()
  }

  async function selectedProject(parent) {
    ownership.project(parent)
    await projectButton(parent.name).and(root.locator('[aria-current=true]')).waitFor(visible)
    check(await projectButton(parent.name).count() === 1)
    await root.locator('.project-header').getByRole('heading', { name: parent.name, exact: true }).waitFor(visible)
    safe()
  }

  async function selectedIds(parent, environmentIds) {
    // Read the application's own UI selection state; never call a business API.
    await page.waitForFunction(hasExpectedSelection, [parent.id, environmentIds], opts)
    safe()
  }

  async function selected(parent, env) {
    if (env) {
      ownership.environment(env, parent)
    }
    await selectedProject(parent)
    if (env) {
      await environmentButton(env.name).and(root.locator('[aria-current=true]')).waitFor(visible)
      check(await environmentButton(env.name).count() === 1)
    }
    await selectedIds(parent, [env?.id ?? 0])
  }

  let currentStage = {}
  async function action(name, task) {
    await beforeAction()
    const start = performance.now()
    const startedAt = new Date().toISOString()
    let code = 'WORKSPACE_ACTION_FAILED'
    try {
      safe()
      await task()
      safe()
      code = 'OK'
    } catch (error) {
      if (error instanceof ProbeError) {
        code = error.code
      }
      throw new ProbeError(code)
    } finally {
      permit(null)
      record({ event: 'ACTION', ...currentStage, action: name, startedAt, endedAt: new Date().toISOString(),
        elapsedMs: Math.round(performance.now() - start), status: code === 'OK' ? 'PASS' : 'FAIL', code })
    }
  }

  async function saved() {
    await dialog.waitFor({ ...opts, state: 'hidden' })
    await root.getByText('Changes saved.', { exact: true }).waitFor(visible)
    safe()
  }

  async function mutate(method, path, body, submit, onResponse, { status = method === 'POST' ? 200 : 204, save = true } = {}) {
    const expected = { method, path: '/api/v1/' + path, body }
    safe()
    await journal.write(journalIntent(expected))
    permit(expected)
    const [response] = await Promise.all([
      page.waitForResponse(res => {
        const url = new URL(res.url())
        return url.origin === config.origin && url.pathname === expected.path &&
          res.request().method() === method
      }, opts),
      typeof submit === 'function' ? submit() : button(submit, dialog).click(opts),
    ])
    permit(null)
    if (response.status() !== status) {
      await journal.write({ event: 'REJECTED', method, path: expected.path, status: response.status() })
      throw new ProbeError(response.status() === 429 ? 'RATE_LIMITED' : 'MUTATION_REJECTED')
    }
    // Capture only validated synthetic identity metadata, not arbitrary bodies.
    const result = await onResponse(status === 200 ? await response.json() : undefined)
    await journal.write({ event: 'COMMITTED', method, path: expected.path, object: result })
    if (save) {
      await saved()
    }
    return result
  }

  async function createProject(name) {
    let item
    await action('create_project', async () => {
      await ready()
      check(await projectButton(name).count() === 0)
      await button('New project').click(opts)
      await dialog.getByRole('heading', { name: 'New project', exact: true }).waitFor(visible)
      await dialog.locator('input').fill(name, opts)
      item = await mutate('POST', 'folders', { name }, 'Save', data => ownership.addProject(data, name))
      await selected(item)
    })
    return item
  }

  async function switchProject(item, env) {
    await action('switch_project', async () => {
      ownership.project(item)
      if (env) {
        ownership.environment(env, item)
      }
      await projectButton(item.name).click(opts)
      if (env) {
        // The pinned Trial selects only the project. Current main selects
        // its first environment as well. Verify the exact owned project
        // and allow only either of those states before the explicit tab
        // click; subsequent writes still require the exact environment ID.
        await selectedProject(item)
        await selectedIds(item, [0, env.id])
        await environmentButton(env.name).waitFor(visible)
        check(await environmentButton(env.name).count() === 1)
        await environmentButton(env.name).click(opts)
      }
      await selected(item, env)
    })
  }

  async function renameProject(item, name) {
    await action('rename_project', async () => {
      await selected(item)
      check(await projectButton(name).count() === 0)
      await button('Project actions').click(opts)
      await button('Rename').click(opts)
      await dialog.getByRole('heading', { name: 'Rename project', exact: true }).waitFor(visible)
      const input = dialog.locator('input')
      check(await input.inputValue(opts) === item.name)
      await input.fill(name, opts)
      const old = item.name
      await mutate('PATCH', 'folders/' + item.id, { name }, 'Save', () => {
        item.name = name
        return item
      })
      await selected(item)
      check(await projectButton(old).count() === 0)
    })
  }

  async function createEnvironment(parent, name, current) {
    let item
    await action('create_environment', async () => {
      await selected(parent, current)
      check(await environmentButton(name).count() === 0)
      await button('New environment').click(opts)
      await dialog.getByRole('heading', { name: 'New environment', exact: true }).waitFor(visible)
      await dialog.locator('input').fill(name, opts)
      item = await mutate('POST', 'folders/' + parent.id + '/collections', { name }, 'Save',
        data => ownership.addEnvironment(data, parent, name))
      await selected(parent, item)
    })
    return item
  }

  async function switchEnvironment(parent, item) {
    await action('switch_environment', async () => {
      ownership.environment(item, parent)
      await environmentButton(item.name).click(opts)
      await selected(parent, item)
    })
  }

  async function renameEnvironment(parent, item, name) {
    await action('rename_environment', async () => {
      await selected(parent, item)
      check(await environmentButton(name).count() === 0)
      await button('Environment actions').click(opts)
      await button('Move or rename').click(opts)
      await dialog.getByRole('heading', { name: 'Move or rename', exact: true }).waitFor(visible)
      const input = dialog.locator('input')
      check(await input.inputValue(opts) === item.name)
      check(await dialog.locator('select').inputValue(opts) === String(parent.id))
      await input.fill(name, opts)
      const old = item.name
      await mutate('PATCH', 'collections/' + item.id, { name, folderId: parent.id }, 'Save', () => {
        item.name = name
        return item
      })
      await selected(parent, item)
      check(await environmentButton(old).count() === 0)
    })
  }

  async function deleteEnvironment(parent, item) {
    await action('delete_environment', async () => {
      await selected(parent, item)
      ownership.emptyEnvironment(item, parent)
      await root.getByText('No variables yet.', { exact: true }).waitFor(visible)
      await button('Environment actions').click(opts)
      await button('Delete environment').click(opts)
      await dialog.getByText('Permanently delete ' + item.name + '? This removes 1 environments and 0 variables.', { exact: true }).waitFor(visible)
      await mutate('DELETE', 'collections/' + item.id, { variableCount: 0 }, 'Delete', () => {
        ownership.environments.delete(item.id)
        return item
      })
      await environmentButton(item.name).waitFor({ ...opts, state: 'hidden' })
      await selected(parent)
    })
  }

  async function deleteProject(item) {
    await action('delete_project', async () => {
      await selected(item)
      ownership.emptyProject(item)
      await root.getByText('No environments yet.', { exact: true }).waitFor(visible)
      await button('Project actions').click(opts)
      await button('Delete project').click(opts)
      await dialog.getByText('Permanently delete ' + item.name + '? This removes 0 environments and 0 variables.', { exact: true }).waitFor(visible)
      await mutate('DELETE', 'folders/' + item.id, { collectionCount: 0, variableCount: 0 }, 'Delete', () => {
        ownership.projects.delete(item.id)
        return item
      })
      await projectButton(item.name).waitFor({ ...opts, state: 'hidden' })
    })
  }

  try {
    if (usageFixtureMode) {
      const outcome = await runUsageFixture(page, config, {
        ownership, selected, action, mutate, check, safe, ready, journal, runId, permit,
        createProject, switchProject, createEnvironment, switchEnvironment, deleteEnvironment, deleteProject,
        record, measurement, fixtureCohort,
        phase: (name, task) => {
          currentStage = { fixturePhase: name, ...(task ? { logicalIndex: task.index, family: task.family, variant: task.variant } : {}) }
        },
      }, usageFixtureMode)
      if (outcome?.recoveryRequired) {
        throw new ProbeError('USAGE_SCHEDULE_FAILED')
      }
      check(ownership.projects.size === 0 && ownership.environments.size === 0 &&
        ownership.variables.size === 0 && ownership.tokens.size === 0)
      await journal.write({ event: 'COMPLETE', remaining: 0 })
      return outcome
    }
    await journal.write({ event: 'SCENARIO_PLAN', ...plan })
    const a = await createProject(nameA)
    const b = await createProject(nameB)
    await switchProject(a)
    await renameProject(a, nameA + '-renamed')
    const dev = await createEnvironment(a, 'dev')
    const test = await createEnvironment(a, 'test', dev)
    await switchEnvironment(a, dev)
    await renameEnvironment(a, dev, 'dev-renamed')
    const controls = { ownership, selected, action, mutate, check, safe, permit, journal, switchEnvironment, runId }
    const stage = task => async () => {
      await ready()
      await selected(a, dev)
      ownership.emptyEnvironment(dev, a)
      ownership.emptyEnvironment(test, a)
      await task()
      await ready()
      await selected(a, dev)
      ownership.emptyEnvironment(dev, a)
      ownership.emptyEnvironment(test, a)
    }
    await executeScenario(plan, {
      variables: stage(() => runVariables(page, config, a, dev, controls)),
      transfer: stage(() => runTransfer(page, config, a, dev, controls)),
      comparison: stage(() => runComparison(page, config, a, dev, test, controls)),
      token_activity: stage(() => runTokenActivity(page, config, a, dev, controls)),
    }, event => {
      currentStage = event.event === 'STAGE_START' ? { stage: event.stage, stageIndex: event.stageIndex } : {}
      record(event)
    })
    await ready()
    await selected(a, dev)
    await deleteEnvironment(a, dev)
    await switchEnvironment(a, test)
    await deleteEnvironment(a, test)
    await deleteProject(a)
    await switchProject(b)
    await deleteProject(b)
    check(ownership.projects.size === 0 && ownership.environments.size === 0 && ownership.variables.size === 0 && ownership.tokens.size === 0)
    await journal.write({ event: 'COMPLETE', remaining: 0 })
  } catch (error) {
    // An ambiguous commit may have happened. Never repeat or infer ownership.
    await journal.write({ event: 'RECOVERY_REQUIRED', projects: [...ownership.projects.values()],
      environments: [...ownership.environments.values()], variables: [...ownership.variables.values()], tokens: [...ownership.tokens.values()] })
    throw error
  } finally {
    permit(null)
    await journal.close()
  }
}
