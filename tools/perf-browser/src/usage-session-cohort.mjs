// Fixed-size readiness barrier for the disposable session-only preflight.
// runWorker owns bounded browser operations and finalization; it must call
// join after verified login/reload, before signing out. No credentials here.
export async function runUsageSessionCohort(runWorker) {
  const deferred = () => {
    let resolve
    const promise = new Promise(done => { resolve = done })
    return { promise, resolve }
  }
  const allReady = deferred()
  const firstFinished = deferred()
  const workers = Array.from({ length: 5 }, (_, index) => ({
    worker: index + 1, ready: false, peerVerified: false, status: 'NOT_STARTED',
  }))
  const pending = []
  let failed = false
  function abort() {
    failed = true
    allReady.resolve(false)
    firstFinished.resolve(false)
  }

  // Pace authentication by admitting the next browser only after the
  // preceding one's initial reload. All five remain signed in at the barrier.
  for (const worker of workers) {
    if (failed) {
      break
    }
    const arrived = deferred()
    worker.status = 'FAIL'
    const operation = (async () => {
      try {
        const result = await runWorker(worker.worker, async verifyPeer => {
          if (worker.ready || typeof verifyPeer !== 'function') {
            abort()
            throw new Error('USAGE_SESSION_BARRIER_INVALID')
          }
          worker.ready = true
          arrived.resolve()
          if (workers.every(item => item.ready)) {
            allReady.resolve(true)
          }
          if (!await allReady.promise || failed) {
            return
          }
          if (worker.worker !== 1) {
            if (!await firstFinished.promise || failed) {
              return
            }
            await verifyPeer()
            worker.peerVerified = true
          }
        })
        if (result?.status === 'PASS' && worker.ready &&
            (worker.worker === 1 || worker.peerVerified) && !failed) {
          worker.status = 'PASS'
        } else {
          abort()
        }
      } catch {
        abort()
      } finally {
        // Failure before arrival releases the admission wait; the admitted
        // peers are allowed to finish their own safe sign-out/close.
        arrived.resolve()
        if (worker.worker === 1) {
          firstFinished.resolve(worker.status === 'PASS')
        }
      }
    })()
    pending.push(operation)
    await arrived.promise
  }
  await Promise.all(pending)
  return { status: !failed && workers.every(worker => worker.status === 'PASS') ? 'PASS' : 'FAIL',
    workers: workers.map(worker => ({ ...worker })) }
}
