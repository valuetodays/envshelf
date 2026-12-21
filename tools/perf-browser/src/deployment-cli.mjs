import { deployment } from './deployment.mjs'
import { ProbeError } from './config.mjs'

const args = process.argv.slice(2)
if (args.length === 1 && args[0] === '--help') {
  console.log('Usage: npm run workload -- --plan pilot.json --journal-dir run-001 [--target https://test.example.com] [--confirm-test-target https://test.example.com] [--channel chrome] [--headed] [--timeout-ms 15000]')
  console.log('Use only a dedicated, authorized test instance. Set ENVSHELF_PERF_TARGET, ENVSHELF_PERF_CONFIRM_TEST_TARGET, ENVSHELF_PERF_USERNAME and ENVSHELF_PERF_PASSWORD in the private environment. Target and confirmation must match exactly; CLI confirmation must also match any environment confirmation.')
  console.log('Optional Prometheus evidence: set ENVSHELF_PERF_PROMETHEUS_URL and ENVSHELF_PERF_PROMETHEUS_INSTANCE. Exit 2 means workload passed but monitoring evidence is incomplete.')
} else {
  const controller = new AbortController()
  const stop = () => controller.abort()
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  try {
    const result = await deployment(args, process.env, {
      signal: controller.signal, emit: event => console.log(JSON.stringify(event)),
    })
    process.exitCode = result.status !== 'PASS' ? 1 : result.metricsStatus && result.metricsStatus !== 'COMPLETE' ? 2 : 0
  } catch (error) {
    console.error(JSON.stringify({ event: 'ERROR', code: error instanceof ProbeError ? error.code : 'WORKLOAD_FAILED' }))
    process.exitCode = 1
  } finally {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
  }
}
