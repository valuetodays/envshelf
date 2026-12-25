import { ProbeError } from './config.mjs'
import { createUsageCohortClaims } from './usage-cohort-claims.mjs'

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
  const claims = createUsageCohortClaims()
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
            requireSafe(!worker.ready)
            try {
              claims.claim(worker.worker, kind, id)
            } catch (error) {
              abort()
              throw error
            }
          },
          async join(snapshot, verify, cleanup) {
            requireSafe(!worker.ready && typeof verify === 'function' && typeof cleanup === 'function')
            claims.seal(worker.worker, snapshot)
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
    claimed: claims.counts() }
}
