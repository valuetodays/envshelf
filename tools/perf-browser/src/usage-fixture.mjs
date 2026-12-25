import { usageFixture, compileUsagePlan } from './usage-plan.mjs'
import { usageCommonActions, withUsageRequests, hasExpectedMaskedRows, hasExpectedMaskedSelection } from './usage-common.mjs'
import { browserExportActions } from './browser-export.mjs'
import { comparisonActions } from './comparison.mjs'
import { expectedUsageDotenv } from './usage-bulk.mjs'
import { usageWriteActions } from './usage-write.mjs'
import { browserImportActions } from './transfer.mjs'
import { usageTaskRoute } from './usage-dispatch.mjs'
import { usageBrowserDispatch } from './usage-browser-dispatch.mjs'
import { scheduleUsage } from './usage-schedule.mjs'
import { summarizeUsageNetwork } from './usage-network.mjs'

// Fixed disposable serial integration case, not a deployable workload.
const serialPlan = Object.freeze({ version: 1, workers: 1, variablesPerEnvironment: 10, blocksPerWorker: 1,
  seed: 42, paceMs: 250, warmupMs: 1000, cooldownMs: 1000 })

// Closed disposable modes. Both sizes have a correctness sample and
// a deterministic serial schedule; neither is a remote workload.
export async function runUsageFixture(page, config, controls, mode = 'fixture') {
  const { ownership, selected, action, mutate, check, safe, ready, journal,
    runId, permit, createProject, switchProject, createEnvironment, switchEnvironment,
    deleteEnvironment, deleteProject, phase, record, measurement, fixtureCohort } = controls
  check(['fixture', 'schedule', 'large-fixture', 'large-schedule', 'cohort-fixture', 'cohort-schedule', 'large-cohort-schedule', 'u01-cohort-schedule'].includes(mode))
  const u01 = mode === 'u01-cohort-schedule'
  const measuredCohort = u01 || ['cohort-schedule', 'large-cohort-schedule'].includes(mode)
  const u01Plan = u01 ? fixtureCohort?.u01Plan : undefined
  check(!u01 || (u01Plan && [1, 5].includes(u01Plan.config.workers) &&
    [10, 100].includes(u01Plan.config.variablesPerEnvironment) && [1, 2, 3].includes(u01Plan.config.blocksPerWorker)))
  const taskLimit = u01 ? u01Plan.config.blocksPerWorker * 100 : 100
  const scheduled = measuredCohort || ['schedule', 'large-schedule'].includes(mode)
  const size = u01 ? u01Plan.config.variablesPerEnvironment :
    ['large-fixture', 'large-schedule', 'large-cohort-schedule'].includes(mode) ? 100 : 10
  const layout = usageFixture(size)
  const fixtureVariables = layout.reduce((sum, project) => sum +
    project.environments.reduce((count, env) => count + env.variables.length, 0), 0)
  const root = page.locator('.workspace')
  const dialog = root.getByRole('dialog')
  const button = (name, scope = root) => scope.getByRole('button', { name, exact: true })
  const opts = { timeout: config.timeoutMs }
  const visible = { ...opts, state: 'visible' }
  const row = key => root.locator('tbody tr').filter({ has: page.getByRole('checkbox', { name: key, exact: true }) })

  async function ownedRow(parent, env, item) {
    ownership.variable(item, parent, env)
    await selected(parent, env)
    const r = row(item.key)
    await r.waitFor(visible)
    check(await r.count() === 1)
    check(await r.getByRole('checkbox', { name: item.key, exact: true }).inputValue(opts) === String(item.id))
    safe()
    return r
  }

  async function masked(parent, env, item) {
    const r = await ownedRow(parent, env, item)
    await r.locator('td:nth-child(3) code').filter({ hasText: /^••••••••$/ }).waitFor(visible)
    return r
  }

  async function create(parent, env, { key, value }, name = 'usage_create_variable') {
    let item
    await action(name, async () => {
      await selected(parent, env)
      check(await row(key).count() === 0)
      await button('Add variable').click(opts)
      await dialog.getByRole('heading', { name: 'Add variable', exact: true }).waitFor(visible)
      await dialog.locator('input').fill(key, opts)
      await dialog.locator('textarea').nth(0).fill(value, opts)
      await dialog.locator('textarea').nth(1).fill('', opts)
      item = await mutate('POST', 'collections/' + env.id + '/variables', { key, value, remark: '' }, 'Save',
        data => ownership.addVariable(data, parent, env, key, ''))
      await masked(parent, env, item)
    })
    return { item, value }
  }

  async function verifyItems(parent, env, items) {
    await ready()
    await selected(parent, env)
    check(items.length > 0)
    for (const item of items) {
      ownership.variable(item, parent, env)
    }
    // The page predicate validates every visible row, exact key/ID, mask
    // and count together; still verify actual selection on both sides.
    const handle = await page.waitForFunction(hasExpectedMaskedRows,
      items.map(({ id, key }) => ({ id, key })), opts)
    await handle.dispose()
    await selected(parent, env)
    safe()
  }

  async function verifyRows(parent, env, entries) {
    await verifyItems(parent, env, entries.map(entry => entry.item))
  }

  async function verifyMaskedSelection(parent, env, item) {
    ownership.variable(item, parent, env)
    safe()
    const handle = await page.waitForFunction(hasExpectedMaskedSelection, {
      projectId: parent.id, projectName: parent.name, environmentId: env.id, environmentName: env.name,
      id: item.id, key: item.key,
    }, opts)
    await handle.dispose()
    safe()
  }

  async function verifyValue(parent, env, { item, value }, name = 'usage_verify_value') {
    await action(name, async () => {
      await verifyMaskedSelection(parent, env, item)
      const r = row(item.key)
      await mutate('POST', 'variables/' + item.id + '/reveal', { purpose: 'reveal' },
        () => button('Reveal', r).click(opts), data => {
          check(data?.id === item.id && data.value === value, 'VARIABLE_VALUE_MISMATCH')
          return item
        }, { save: false })
      await button('Hide', r).waitFor(visible)
      check(await r.locator('td:nth-child(3) code').textContent(opts) === (value || '(empty)'), 'VARIABLE_VALUE_MISMATCH')
      await button('Hide', r).click(opts)
      await verifyMaskedSelection(parent, env, item)
    })
  }

  async function remove(parent, env, item, name = 'usage_delete_variable') {
    await action(name, async () => {
      const r = await masked(parent, env, item)
      await r.getByRole('checkbox', { name: item.key, exact: true }).check(opts)
      await root.getByText('1 selected', { exact: true }).waitFor(visible)
      await button('Delete selected').click(opts)
      await dialog.getByText('Permanently delete 1 selected variables from ' + env.name + '?', { exact: true }).waitFor(visible)
      await dialog.getByText(item.key, { exact: true }).waitFor(visible)
      await mutate('POST', 'collections/' + env.id + '/variables/bulk-delete', { ids: [item.id] }, 'Delete', () => {
        ownership.variable(item, parent, env)
        ownership.variables.delete(item.id)
        return item
      }, { status: 204 })
      await row(item.key).waitFor({ ...opts, state: 'hidden' })
      await selected(parent, env)
    })
  }

  const projects = []
  async function prepareFixture() {
    phase('prepare')
    await journal.write({ event: 'USAGE_FIXTURE_BEGIN', variablesPerEnvironment: size, projects: 2, environments: 4 })
    for (const definition of layout) {
      const parent = await createProject('perf-' + runId + '-usage-' + definition.slot)
      const environments = []
      projects.push({ parent, environments })
      for (const [index, spec] of definition.environments.entries()) {
        const env = await createEnvironment(parent, index === 0 ? 'dev' : 'test', environments.at(-1)?.env)
        const entries = []
        environments.push({ env, entries })
        for (const variable of spec.variables) {
          entries.push(await create(parent, env, variable))
        }
        await verifyRows(parent, env, entries)
      }
    }
    check(ownership.projects.size === 2 && ownership.environments.size === 4 &&
      ownership.variables.size === fixtureVariables && ownership.tokens.size === 0)
    await journal.write({ event: 'USAGE_FIXTURE_READY', projects: 2, environments: 4, variables: fixtureVariables })

    // Re-enter every environment after all resources exist, not just immediately
    // after a write. This verifies actual reads, identity and masked data.
    phase('revisit')
    for (const { parent, environments } of projects) {
      await switchProject(parent, environments[0].env)
      for (const { env, entries } of environments) {
        await switchEnvironment(parent, env)
        await action('usage_verify_rows', () => verifyRows(parent, env, entries))
        for (const entry of entries) {
          await verifyValue(parent, env, entry)
        }
      }
    }
    await journal.write({ event: 'USAGE_FIXTURE_REVISITED', variables: fixtureVariables })
  }

  const common = usageCommonActions(page, config, { selected, masked, verifyRows, check, safe, mutate })
  const writer = usageWriteActions(page, config, { ownership, selected, masked, mutate, check, safe })

  // Only the scheduled leg has HTTP attribution. Keep all existing
  // correctness checks in the fixed samples and in the measured leg.
  function auxiliary(kind, work) {
    return scheduled ? measurement.withAuxiliary(kind, work) : work()
  }

  async function exerciseWrite(parent, env, entries) {
    await verifyRows(parent, env, entries)
    const temporary = await create(parent, env, { key: 'PERF_USAGE_TEMP', value: 'synthetic-write-before' }, 'usage_write_create')
    await action('usage_write_metadata', () => writer.editMetadata(parent, env, temporary, 'PERF_USAGE_TEMP_EDITED', 'fixture remark'))
    await action('usage_write_value', () => writer.editValue(parent, env, temporary, 'synthetic-write-after'))
    await auxiliary('verification', () => verifyValue(parent, env, temporary, 'usage_write_verify'))
    await remove(parent, env, temporary.item, 'usage_write_delete')
    await verifyRows(parent, env, entries)
    return temporary
  }

  async function exerciseImport(parent, env, entries) {
    await verifyRows(parent, env, entries)
    const importer = browserImportActions(page, config, parent, env, {
      ownership, selected, mutate, check, journal, baseline: entries.map(entry => entry.item),
      verifyAll: items => verifyItems(parent, env, items),
    })
    await action('usage_import_preview_cancel', importer.previewCancel)
    await action('usage_import_preview_file', importer.previewFile)
    let imported
    await action('usage_import_apply', async () => {
      imported = await importer.apply()
    })
    await auxiliary('verification', async () => {
      for (const item of imported) {
        await verifyValue(parent, env, { item, value: item.key === 'PERF_IMPORT_A' ? '' : 'synthetic-中文' }, 'usage_import_verify')
      }
    })
    await auxiliary('fixture_maintenance', async () => {
      for (const item of imported) {
        await remove(parent, env, item, 'usage_import_delete')
      }
    })
    await auxiliary('verification', async () => {
      await verifyRows(parent, env, entries)
      for (const entry of entries) {
        await verifyValue(parent, env, entry, 'usage_baseline_verify')
      }
    })
    return imported
  }

  function assertBaselineOwnership() {
    check(ownership.projects.size === 2 && ownership.environments.size === 4 &&
      ownership.variables.size === fixtureVariables && ownership.tokens.size === 0)
  }

  function browserFor(plan, worker = 1) {
    return usageBrowserDispatch(page, config, projects, { common, writer, action, selected, masked, verifyRows,
      verifyValue, exerciseWrite, exerciseImport, switchProject, switchEnvironment, ownership, mutate, check, safe, permit,
    }, { worker, clipboard: plan.clipboard })
  }

  async function cleanupFixture() {
    phase('cleanup')
    for (const { parent, environments } of projects) {
      await switchProject(parent, environments[0].env)
      for (const { env, entries } of environments) {
        await switchEnvironment(parent, env)
        await verifyRows(parent, env, entries)
        for (const { item } of entries) {
          await remove(parent, env, item)
        }
        await deleteEnvironment(parent, env)
      }
      await deleteProject(parent)
    }
  }

  async function routerSample() {
    // Route a bounded sample from the actual compiled plan. This is not
    // the 100-action measured schedule: one per route, plus the other search
    // and a cross-Project browse after the first Environment switch.
    phase('router_sample')
    const plan = compileUsagePlan({ version: 1, workers: 1, variablesPerEnvironment: size, blocksPerWorker: 1,
      seed: 42, paceMs: 250, warmupMs: 0, cooldownMs: 0 })
    const browser = browserFor(plan)
    const tasks = plan.workers[0].actions.map(task => ({ worker: 1, ...task }))
    const routes = ['browse', 'browse', 'search', 'search', 'revealHide', 'copyKey', 'copyValue', 'download', 'copyAll',
      'compare', 'write', 'importAdditive']
    const seen = new Set()
    for (const route of routes) {
      const task = tasks.find(candidate => !seen.has(candidate.index) &&
        usageTaskRoute(candidate, { worker: 1, clipboard: plan.clipboard }) === route)
      check(task !== undefined)
      seen.add(task.index)
      const result = await browser.execute(task)
      check(result.status === 'PASS' && result.route === route)
      await journal.write({ event: 'USAGE_ROUTER_TASK_VERIFIED', ...task, route })
    }
    await browser.restoreFirst()
    assertBaselineOwnership()
    await journal.write({ event: 'USAGE_ROUTER_SAMPLE_VERIFIED', tasks: routes.length })
  }

  if (scheduled && !measuredCohort) {
    let browser
    const input = { ...serialPlan, variablesPerEnvironment: size }
    const plan = compileUsagePlan(input)
    const result = await scheduleUsage(input, {
      prepare: async ({ worker }) => {
        check(worker === 1)
        await prepareFixture()
        // Prepare ends with the exact initial Environment selected.
        const { parent, environments } = projects[0]
        await switchProject(parent, environments[0].env)
        browser = browserFor(plan)
        assertBaselineOwnership()
        return { status: 'PASS' }
      },
      execute: task => measurement.withTask(task, async () => {
        phase('measure', task)
        await journal.write({ event: 'USAGE_TASK_BEGIN', ...task })
        const result = await browser.execute(task)
        safe()
        assertBaselineOwnership()
        check(result.status === 'PASS')
        await journal.write({ event: 'USAGE_TASK_VERIFIED', ...task, route: result.route })
        return result
      }),
      cleanup: async ({ worker }) => {
        check(worker === 1)
        phase('cleanup')
        await browser.restoreFirst()
        await cleanupFixture()
        check(ownership.projects.size === 0 && ownership.environments.size === 0 &&
          ownership.variables.size === 0 && ownership.tokens.size === 0)
        return { status: 'PASS' }
      },
    }, { measureLimitMs: 360000, onMeasureStart: measurement.start, onMeasureEnd: measurement.finish })
    record({ event: 'USAGE_SCHEDULE', ...result })
    await journal.write({ event: 'USAGE_SCHEDULE_RESULT', status: result.status, reason: result.reason,
      recoveryRequired: result.recoveryRequired, plannedActions: result.plannedActions, completedActions: result.actions.length })
    return result
  }

  await prepareFixture()
  if (mode === 'cohort-fixture' || measuredCohort) {
    check(fixtureCohort && typeof fixtureCohort.join === 'function')
    assertBaselineOwnership()
    const snapshot = () => ({
      projects: [...ownership.projects.values()].map(({ id }) => ({ id })),
      environments: [...ownership.environments.values()].map(({ id, folderId }) => ({ id, folderId })),
      variables: [...ownership.variables.values()].map(({ id, collectionId }) => ({ id, collectionId })),
    })
    await journal.write({ event: 'USAGE_COHORT_READY', ...snapshot() })
    let browser
    const verify = async () => {
      phase('cohort_verify')
      for (const { parent, environments } of projects) {
        await switchProject(parent, environments[0].env)
        for (const { env, entries } of environments) {
          await switchEnvironment(parent, env)
          await action('usage_verify_rows', () => verifyRows(parent, env, entries))
        }
      }
      if (measuredCohort) {
        const { parent, environments } = projects[0]
        await switchProject(parent, environments[0].env)
        await selected(parent, environments[0].env)
        browser = browserFor(u01 ? u01Plan : { clipboard: 'disabled' }, fixtureCohort.worker)
      }
      safe()
      assertBaselineOwnership()
      await journal.write({ event: 'USAGE_COHORT_VERIFIED', variables: fixtureVariables })
      record({ event: 'USAGE_COHORT_VERIFIED', variables: fixtureVariables })
      return snapshot()
    }
    const cleanup = async () => {
      if (measuredCohort) {
        phase('cleanup')
        await browser.restoreFirst()
      }
      await cleanupFixture()
      check(ownership.projects.size === 0 && ownership.environments.size === 0 &&
        ownership.variables.size === 0 && ownership.tokens.size === 0)
      return { status: 'PASS' }
    }
    if (measuredCohort) {
      await fixtureCohort.join(snapshot(), {
        verify, cleanup,
        start: () => {
          safe()
          measurement.start()
        },
        finish: () => {
          const evidence = summarizeUsageNetwork(measurement.finish())
          check(evidence.status === 'COMPLETE' && evidence.byTrafficClass.unattributed.total === 0 &&
            evidence.records.every(row => row.worker === fixtureCohort.worker && row.logicalIndex <= taskLimit && row.group !== 'auth'),
          'USAGE_NETWORK_INCOMPLETE')
          check(evidence.summary.failed === 0, 'USAGE_NETWORK_FAILURE')
          safe()
        },
        execute: task => measurement.withTask(task, async () => {
          check(task.worker === fixtureCohort.worker && task.index >= 1 && task.index <= taskLimit)
          phase('measure', task)
          await journal.write({ event: 'USAGE_TASK_BEGIN', ...task })
          const result = await browser.execute(task)
          safe()
          assertBaselineOwnership()
          check(result.status === 'PASS')
          await journal.write({ event: 'USAGE_TASK_VERIFIED', ...task, route: result.route })
          return { ...result, snapshot: snapshot() }
        }),
      })
    } else {
      await fixtureCohort.join(snapshot(), verify, cleanup)
    }
    return
  }
  if (mode === 'large-fixture') {
    // Keep the larger correctness case bounded: run every business route
    // on the populated fixture, rather than duplicating the fixed small
    // samples or claiming a complete measurement block.
    phase('router_sample')
    await switchProject(projects[0].parent, projects[0].environments[0].env)
    await routerSample()
    await cleanupFixture()
    return
  }
  // Exercise a fixed common-path sample on populated owned environments.
  // This is a functional adapter check, not the scheduled measurement mix.
  phase('common_path')
  for (const { parent, environments } of projects) {
    await switchProject(parent, environments[0].env)
    for (const { env, entries } of environments) {
      await switchEnvironment(parent, env)
      await action('usage_browse', () => common.browse(parent, env, entries))
      await action('usage_search', () => common.search(parent, env, entries))
      await action('usage_copy_key', () => common.copy(parent, env, entries[0], 'key'))
      await action('usage_copy_value', () => common.copy(parent, env, entries[0], 'value'))
    }
  }
  await journal.write({ event: 'USAGE_COMMON_PATH_VERIFIED', browsed: 4, searched: 4, copiedKeys: 4, copiedValues: 4 })
  // Bulk read paths use the same already owned data, with no new writes.
  phase('bulk_path')
  for (const { parent, environments } of projects) {
    await switchProject(parent, environments[0].env)
    for (const { env, entries } of environments) {
      await switchEnvironment(parent, env)
      const exports = browserExportActions(page, config, parent, env, {
        items: entries.map(entry => entry.item), bytes: expectedUsageDotenv(entries),
        ownedRow: item => masked(parent, env, item), verifyAll: () => verifyRows(parent, env, entries), selected, check, safe, permit,
      })
      await action('usage_download_dotenv', exports.downloadDotenv)
      await journal.write({ event: 'USAGE_EXPORT_VERIFIED', collectionId: env.id, kind: 'download' })
      await action('usage_copy_dotenv', exports.copyDotenv)
      await journal.write({ event: 'USAGE_EXPORT_VERIFIED', collectionId: env.id, kind: 'copy_all' })
    }
    const [left, right] = environments
    await switchEnvironment(parent, left.env)
    const records = environments.map(({ entries }) => new Map(entries.map(entry => [entry.item.key, entry])))
    const comparison = comparisonActions(page, config, parent, left.env, right.env, records,
      { ownership, selected, mutate, check, safe, batchRows: true })
    await action('usage_compare', comparison.enter)
    await action('usage_filter_comparison', () => withUsageRequests(page, config.origin, 0,
      () => comparison.filter('PERF_USAGE_0005'), check))
  }
  await journal.write({ event: 'USAGE_BULK_PATH_VERIFIED', downloaded: 4, copied: 4, compared: 2, filtered: 2 })
  // Keep all original data unchanged. A single bounded sample covers the
  // reversible write/import paths before the actual scheduler integration.
  phase('write_path')
  for (const { parent, environments } of projects) {
    await switchProject(parent, environments[0].env)
    await action('usage_search_project', () => writer.searchProject(parent, environments[0].env, projects.map(p => p.parent)))
  }
  const { parent, environments: [{ env, entries }] } = projects[0]
  await switchProject(parent, env)
  const temporary = await exerciseWrite(parent, env, entries)
  const imported = await exerciseImport(parent, env, entries)
  check(ownership.projects.size === 2 && ownership.environments.size === 4 &&
    ownership.variables.size === fixtureVariables && ownership.tokens.size === 0)
  await journal.write({ event: 'USAGE_WRITE_PATH_VERIFIED', collectionId: env.id, temporaryId: temporary.item.id,
    importedIds: imported.map(item => item.id), retained: entries.length })
  await routerSample()
  await cleanupFixture()
}
