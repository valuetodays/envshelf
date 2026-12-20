import { parseConfig, parseSessionConfig, ProbeError } from './config.mjs'
import { probe } from './probe.mjs'

const args = process.argv.slice(2)
const session = args[0] === '--session'
if (session) {
  args.shift()
}
if (args.length === 1 && args[0] === '--help') {
  console.log('Usage: npm run ' + (session ? 'session' : 'probe') + ' -- --target https://test.example.com [--headed] [--channel chrome] [--timeout-ms 15000]')
  if (session) {
    console.log('Set ENVSHELF_PERF_USERNAME and ENVSHELF_PERF_PASSWORD in the private environment.')
  }
} else {
  try {
    const config = (session ? parseSessionConfig : parseConfig)(args, process.env)
    const result = await probe(config, { session, emit: event => console.log(JSON.stringify(event)) })
    process.exitCode = result.status === 'PASS' ? 0 : 1
  } catch (error) {
    // Do not print exception messages, URLs, environment, or page content.
    console.error(JSON.stringify({ event: 'ERROR', code: error instanceof ProbeError ? error.code : 'PROBE_FAILED' }))
    process.exitCode = 1
  }
}
