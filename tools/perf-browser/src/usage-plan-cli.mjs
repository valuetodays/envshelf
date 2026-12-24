import { open } from 'node:fs/promises'
import { compileUsagePlan } from './usage-plan.mjs'

const args = process.argv.slice(2)
if (args.length === 1 && args[0] === '--help') {
  console.log('Usage: npm run usage-plan -- usage-serial.example.json')
  console.log('Offline only: validates and prints a synthetic plan; no network, credentials or workload.')
} else {
  try {
    if (args.length !== 1) {
      throw new Error('invalid arguments')
    }
    const file = await open(args[0], 'r')
    let input
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.size > 8192) {
        throw new Error('invalid input')
      }
      const buffer = Buffer.alloc(8193)
      let size = 0
      while (size < buffer.length) {
        const { bytesRead } = await file.read(buffer, size, buffer.length - size, null)
        if (bytesRead === 0) {
          break
        }
        size += bytesRead
      }
      if (size > 8192) {
        throw new Error('invalid input')
      }
      input = JSON.parse(buffer.subarray(0, size).toString('utf8'))
    } finally {
      await file.close()
    }
    console.log(JSON.stringify(compileUsagePlan(input), null, 2))
  } catch {
    // Do not expose input, path, credentials or exception details.
    console.error(JSON.stringify({ event: 'ERROR', code: 'INVALID_USAGE_PLAN' }))
    process.exitCode = 1
  }
}
