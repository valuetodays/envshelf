import { ProbeError } from './config.mjs'
import { validId } from './ownership.mjs'
import { USAGE_WEIGHTS } from './usage-plan.mjs'

const kinds = ['projects', 'environments', 'variables']
const temporaryLimit = Object.freeze({ variable_write: 1, import: 2 })

function check(condition) {
  if (!condition) {
    throw new ProbeError('USAGE_COHORT_OWNERSHIP_FAILED')
  }
}

// Exact per-type claims survive deletion. Initial fixtures are sealed once;
// measured task claims are separate and admitted only within an active task.
export function createUsageCohortClaims(size = 10, { workers = 5, blocksPerWorker = 1 } = {}) {
  check([10, 100].includes(size) && [1, 5].includes(workers) && [1, 2, 3].includes(blocksPerWorker))
  const limits = Object.freeze({ projects: 2, environments: 4, variables: size * 4 })
  const claims = Object.fromEntries(kinds.map(kind => [kind, new Map()]))
  const baseline = new Map()
  const active = new Map()
  const touched = new Map()

  function workerValid(worker) {
    check(Number.isInteger(worker) && worker >= 1 && worker <= workers)
  }

  function claim(worker, kind, id) {
    workerValid(worker)
    check(kinds.includes(kind) && validId(id) && !claims[kind].has(id))
    if (!baseline.has(worker)) {
      check([...claims[kind].values()].filter(owner => owner === worker).length < limits[kind])
    } else {
      const task = active.get(worker)
      check(kind === 'variables' && task && task.count < task.limit)
      task.count += 1
    }
    claims[kind].set(id, worker)
  }

  function normalize(snapshot) {
    check(snapshot && kinds.every(kind => Array.isArray(snapshot[kind]) && snapshot[kind].length === limits[kind]))
    const result = Object.fromEntries(kinds.map(kind => [kind, snapshot[kind].map(item => ({
      id: item?.id, ...(kind === 'environments' ? { folderId: item?.folderId } :
        kind === 'variables' ? { collectionId: item?.collectionId } : {}),
    })).sort((a, b) => a.id - b.id)]))
    for (const kind of kinds) {
      const ids = result[kind].map(item => item.id)
      check(ids.every(validId) && new Set(ids).size === limits[kind])
    }
    check(result.environments.every(item => result.projects.some(parent => parent.id === item.folderId)) &&
      result.variables.every(item => result.environments.some(parent => parent.id === item.collectionId)))
    check(result.projects.every(item => result.environments.filter(env => env.folderId === item.id).length === 2) &&
      result.environments.every(item => result.variables.filter(variable => variable.collectionId === item.id).length === size))
    return result
  }

  function seal(worker, snapshot) {
    workerValid(worker)
    check(!baseline.has(worker))
    const initial = normalize(snapshot)
    for (const kind of kinds) {
      const own = [...claims[kind]].filter(([, owner]) => owner === worker).map(([id]) => id)
      check(own.length === limits[kind] && initial[kind].every(item => claims[kind].get(item.id) === worker))
    }
    baseline.set(worker, JSON.stringify(initial))
    touched.set(worker, new Set())
  }

  function verifyBaseline(worker, snapshot) {
    workerValid(worker)
    check(baseline.has(worker) && baseline.get(worker) === JSON.stringify(normalize(snapshot)))
  }

  function beginTask(task) {
    const { worker, index, block, family } = task
    workerValid(worker)
    check(baseline.has(worker) && !active.has(worker) && Number.isInteger(index) &&
      index >= 1 && index <= 100 * blocksPerWorker && block === Math.ceil(index / 100) &&
      Object.hasOwn(USAGE_WEIGHTS, family) && index === touched.get(worker).size + 1 && !touched.get(worker).has(index))
    touched.get(worker).add(index)
    active.set(worker, { count: 0, limit: temporaryLimit[family] ?? 0 })
  }

  function endTask(worker, snapshot) {
    const task = active.get(worker)
    check(task && task.count === task.limit)
    verifyBaseline(worker, snapshot)
    active.delete(worker)
  }

  function cancelTask(worker) {
    active.delete(worker)
  }

  return { claim, seal, verifyBaseline, beginTask, endTask, cancelTask,
    counts: () => Object.fromEntries(kinds.map(kind => [kind, claims[kind].size])) }
}
