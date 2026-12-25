import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, delimiter } from 'node:path'
import { fileURLToPath } from 'node:url'

const exec = promisify(execFile)

test('failed Docker fixture startup removes only the created container', { skip: process.platform !== 'linux', timeout: 15000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'perf-fixture-mock-'))
  const log = join(dir, 'commands')
  try {
    await writeFile(join(dir, 'docker'), `#!/usr/bin/env node
const fs = require('node:fs')
const assert = require('node:assert/strict')
const args = process.argv.slice(2)
const id = '1'.repeat(64)
fs.appendFileSync(process.env.MOCK_DOCKER_LOG, args[0] + '\\n')
switch (args[0]) {
  case 'create':
    assert.equal(args[1], '--cidfile')
    assert.equal(args[3], '--pull=never')
    assert.equal(args[4], '--publish')
    assert.match(args[5], /^127\\.0\\.0\\.1:[0-9]+:8080$/)
    assert.equal(process.env.ENVSHELF_DATA_DIR, '/data')
    assert.equal(process.env.ENVSHELF_LISTEN_ADDR, '0.0.0.0:8080')
    assert.ok(process.env.ENVSHELF_MASTER_KEY)
    fs.writeFileSync(args[2], id)
    process.stdout.write(id + '\\n')
    break
  case 'start':
    assert.equal(args[1], id)
    process.exitCode = 1
    break
  case 'rm':
    assert.deepEqual(args.slice(1), ['-f', '-v', id])
    break
  default:
    process.exitCode = 2
}
`, { mode: 0o700 })
    const env = { ...process.env, PATH: dir + delimiter + process.env.PATH, MOCK_DOCKER_LOG: log,
      ENVSHELF_PERF_FIXTURE_IMAGE: 'example/envshelf:v-trial-20261220-02' }
    // Do not recursively inherit the parent node:test process marker.
    delete env.NODE_TEST_CONTEXT
    const fixture = fileURLToPath(new URL('./envshelf.test.mjs', import.meta.url))
    // Exercise all independently bootstrapped cases. Each failed startup
    // must remove exactly its own container, not retry or remove others.
    for (const name of ['standalone driver against a disposable real EnvShelf HTTP target',
      'larger usage correctness against a separate disposable real EnvShelf HTTP target',
      'larger usage schedule against a separate disposable real EnvShelf HTTP target']) {
      await assert.rejects(exec(process.execPath, ['--test', '--test-name-pattern=^' + name + '$', fixture],
        { env, timeout: 10000 }), error => {
        return error.code === 1 && error.stdout.includes('DISPOSABLE_DOCKER_FIXTURE_FAILED')
      })
      assert.equal(await readFile(log, 'utf8'), 'create\nstart\nrm\n')
      await rm(log)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
