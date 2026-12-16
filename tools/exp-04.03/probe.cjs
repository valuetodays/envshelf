const node = '/usr/local/bin/node'
const file = '/lab/input.env'
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const dotenv = require('dotenv')
const data = fs.readFileSync(file)
const native = execFileSync(node, ['--env-file=' + file, '-p', 'JSON.stringify(process.env)'],
  { env: {}, maxBuffer: 16 << 20 })
const parsed = require('node:util').parseEnv(data.toString('utf8'))
const npm = dotenv.parse(data)
const config = dotenv.config({ path: file, quiet: true })
if (config.error) {
  throw config.error
}
process.stdout.write(JSON.stringify({
  CON03: JSON.parse(native), CON04: parsed, CON05: npm,
  CON06: config.parsed, CON06env: process.env
}))
