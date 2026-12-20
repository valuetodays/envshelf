import { parseConfig, ProbeError } from './config.mjs'
import { probe } from './probe.mjs'

if (process.argv.length === 3 && process.argv[2] === '--help') {
  console.log('Usage: npm run probe -- --target https://test.example.com [--headed] [--channel chrome] [--timeout-ms 15000]')
} else {
  try {
    const config = parseConfig(process.argv.slice(2), process.env)
    const result = await probe(config, { emit: event => console.log(JSON.stringify(event)) })
    process.exitCode = result.status === 'PASS' ? 0 : 1
  } catch (error) {
    // Do not print exception messages, URLs, environment, or page content.
    console.error(JSON.stringify({ event: 'ERROR', code: error instanceof ProbeError ? error.code : 'PROBE_FAILED' }))
    process.exitCode = 1
  }
}
