import { usageDispatcher } from './usage-dispatch.mjs'
import { browserExportActions } from './browser-export.mjs'
import { comparisonActions } from './comparison.mjs'
import { expectedUsageDotenv } from './usage-bulk.mjs'
import { withUsageRequests } from './usage-common.mjs'

// One prepared worker's owned browser state. Call only with the actual
// registered fixture and already selected first Environment.
export function usageBrowserDispatch(page, config, projects, { common, writer, action, selected, masked, verifyRows,
  verifyValue, exerciseWrite, exerciseImport, switchProject, switchEnvironment, ownership, mutate, check, safe, permit,
}, { worker, clipboard }) {
  check(projects.length === 2 && projects.every(p => p.environments.length === 2))
  let projectIndex = 0
  let environmentIndex = 0
  let searchCount = 0

  function target() {
    const { parent, environments } = projects[projectIndex]
    const { env, entries } = environments[environmentIndex]
    return { parent, env, entries }
  }

  async function navigate(p, e) {
    const { parent, environments } = projects[p]
    if (p !== projectIndex) {
      await switchProject(parent, environments[0].env)
      projectIndex = p
      environmentIndex = 0
    }
    if (e !== environmentIndex) {
      await switchEnvironment(parent, environments[e].env)
      environmentIndex = e
    }
    await selected(parent, environments[e].env)
  }

  function exportsFor(parent, env, entries) {
    return browserExportActions(page, config, parent, env, {
      items: entries.map(entry => entry.item), bytes: expectedUsageDotenv(entries),
      ownedRow: item => masked(parent, env, item), verifyAll: () => verifyRows(parent, env, entries), selected, check, safe, permit,
    })
  }

  const execute = usageDispatcher({ worker, clipboard }, {
    browse: async () => {
      const slot = (projectIndex * 2 + environmentIndex + 1) % 4
      await navigate(Math.floor(slot / 2), slot % 2)
      const { parent, env, entries } = target()
      await action('usage_browse', () => common.browse(parent, env, entries))
    },
    search: async ({ index }) => {
      const { parent, env, entries } = target()
      searchCount += 1
      if (searchCount % 2 === 0) {
        await action('usage_search_project', () => writer.searchProject(parent, env, projects.map(p => p.parent)))
      } else {
        const chosen = entries[(index - 1) % entries.length]
        await action('usage_search', () => common.search(parent, env, [chosen, ...entries.filter(entry => entry !== chosen)]))
      }
    },
    revealHide: async ({ index }) => {
      const { parent, env, entries } = target()
      await verifyValue(parent, env, entries[(index - 1) % entries.length])
    },
    copyKey: async ({ index }) => {
      const { parent, env, entries } = target()
      await action('usage_copy_key', () => common.copy(parent, env, entries[(index - 1) % entries.length], 'key'))
    },
    copyValue: async ({ index }) => {
      const { parent, env, entries } = target()
      await action('usage_copy_value', () => common.copy(parent, env, entries[(index - 1) % entries.length], 'value'))
    },
    download: async () => {
      const { parent, env, entries } = target()
      await action('usage_download_dotenv', exportsFor(parent, env, entries).downloadDotenv)
    },
    copyAll: async () => {
      const { parent, env, entries } = target()
      await action('usage_copy_dotenv', exportsFor(parent, env, entries).copyDotenv)
    },
    compare: async () => {
      const { parent, environments } = projects[projectIndex]
      const original = environmentIndex
      await navigate(projectIndex, 0)
      const [left, right] = environments
      const records = environments.map(({ entries }) => new Map(entries.map(entry => [entry.item.key, entry])))
      const comparison = comparisonActions(page, config, parent, left.env, right.env, records,
        { ownership, selected, mutate, check, safe, batchRows: true })
      await action('usage_compare', comparison.enter)
      const different = comparison.expected.find(row => row.different)
      check(different !== undefined)
      await action('usage_filter_comparison', () => withUsageRequests(page, config.origin, 0,
        () => comparison.filter(different.key), check))
      // Comparison has no active Environment. Explicitly leave it even
      // when the original selection was the left tab.
      await switchEnvironment(parent, environments[original].env)
      environmentIndex = original
      await verifyRows(parent, environments[original].env, environments[original].entries)
    },
    write: async () => {
      const { parent, env, entries } = target()
      await exerciseWrite(parent, env, entries)
    },
    importAdditive: async () => {
      const { parent, env, entries } = target()
      await exerciseImport(parent, env, entries)
    },
  })
  return { execute, restoreFirst: () => navigate(0, 0) }
}
