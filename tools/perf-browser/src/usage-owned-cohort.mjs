import { ProbeError } from './config.mjs'
import { validId } from './ownership.mjs'

const limits = Object.freeze({ projects: 2, environments: 4, variables: 40 })
const kinds = Object.keys(limits)

// Only identity metadata enters the coordinator. Each resource type has its
// own ID namespace; deleted IDs remain claimed for the entire cohort.
export async function runUsageOwnedCohort(runWorker) {
  const deferred = () => {
    let resolve
    const promise = new Promise(done => { resolve = done })
    return { promise, resolve }
  }
  const allReady = deferred()
  const allVerified = deferred()
  const workers = Array.from({ length: 5 }, (_, index) => ({
    worker: index + 1, ready: false, verified: false, cleaned: false, status: 'NOT_STARTED',
  }))
  const gates = workers.map(() => deferred())
  const claims = Object.fromEntries(kinds.map(kind => [kind, new Map()]))
  const pending = []
  let failed = false

  function abort() {
    failed = true
    allReady.resolve(false)
    allVerified.resolve(false)
    for (const gate of gates) {
      gate.resolve(false)
    }
  }

  function requireSafe(condition) {
    if (failed || !condition) {
      abort()
      throw new ProbeError('USAGE_COHORT_OWNERSHIP_FAILED')
    }
  }

  function validate(worker, snapshot) {
    requireSafe(snapshot && kinds.every(kind => Array.isArray(snapshot[kind]) &&
      snapshot[kind].length === limits[kind]))
    for (const kind of kinds) {
      const ids = snapshot[kind].map(item => item?.id)
      const own = [...claims[kind]].filter(([, owner]) => owner === worker).map(([id]) => id)
      requireSafe(new Set(ids).size === limits[kind] && own.length === limits[kind] &&
        ids.every(id => validId(id) && claims[kind].get(id) === worker))
    }
    requireSafe(snapshot.environments.every(item => snapshot.projects.some(parent => parent.id === item.folderId)) &&
      snapshot.variables.every(item => snapshot.environments.some(parent => parent.id === item.collectionId)))
    requireSafe(snapshot.projects.every(item => snapshot.environments.filter(env => env.folderId === item.id).length === 2) &&
      snapshot.environments.every(item => snapshot.variables.filter(variable => variable.collectionId === item.id).length === 10))
  }

  for (const worker of workers) {
    if (failed) {
      break
    }
    const arrived = deferred()
    worker.status = 'FAIL'
    const operation = (async () => {
      try {
        const result = await runWorker(worker.worker, {
          claim(kind, id) {
            requireSafe(!worker.ready && kinds.includes(kind) && validId(id) && !claims[kind].has(id))
            requireSafe([...claims[kind].values()].filter(owner => owner === worker.worker).length < limits[kind])
            claims[kind].set(id, worker.worker)
          },
          async join(snapshot, verify, cleanup) {
            requireSafe(!worker.ready && typeof verify === 'function' && typeof cleanup === 'function')
            validate(worker.worker, snapshot)
            worker.ready = true
            arrived.resolve()
            if (workers.every(item => item.ready)) {
              allReady.resolve(true)
            }
            requireSafe(await allReady.promise)
            // All 230 exact resources coexist. No deletion is admitted until
            // every browser has rechecked its own rows in the shared fixture.
            await verify()
            requireSafe(true)
            worker.verified = true
            if (workers.every(item => item.verified)) {
              allVerified.resolve(true)
              gates[0].resolve(true)
            }
            requireSafe(await allVerified.promise)
            requireSafe(await gates[worker.worker - 1].promise)
            await cleanup()
            requireSafe(true)
            worker.cleaned = true
          },
        })
        requireSafe(result?.status === 'PASS' && worker.cleaned)
        worker.status = 'PASS'
        // Next cleanup waits for the preceding browser's final END, not
        // just the last delete. Any failed/ambiguous worker stops admission.
        if (worker.worker < workers.length) {
          gates[worker.worker].resolve(true)
        }
      } catch {
        abort()
      } finally {
        arrived.resolve()
      }
    })()
    pending.push(operation)
    await arrived.promise
  }
  await Promise.all(pending)
  return { status: !failed && workers.every(worker => worker.status === 'PASS') ? 'PASS' : 'FAIL',
    workers: workers.map(worker => ({ ...worker })),
    claimed: Object.fromEntries(kinds.map(kind => [kind, claims[kind].size])) }
}
