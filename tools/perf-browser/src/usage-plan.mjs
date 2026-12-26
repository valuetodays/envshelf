import { createHash } from 'node:crypto'
import { ProbeError } from './config.mjs'

// A logical action is a verified business task, not an HTTP request.
export const USAGE_WEIGHTS = Object.freeze({
  browse: 30,
  search: 15,
  individual: 20,
  browser_export: 10,
  compare: 10,
  variable_write: 10,
  import: 5,
})

export const USAGE_PHASES = Object.freeze(['prepare', 'warmup', 'measure', 'cooldown', 'cleanup'])
const keys = ['version', 'workers', 'variablesPerEnvironment', 'blocksPerWorker', 'seed', 'paceMs', 'warmupMs', 'cooldownMs']
const fixtureProjects = 2
const fixtureEnvironments = 2

function require(condition) {
  if (!condition) {
    throw new ProbeError('INVALID_USAGE_PLAN')
  }
}

function integer(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max
}

// Deterministic 32-bit PRNG for test schedule shuffling, not security.
function shuffled(values, seed) {
  const result = [...values]
  let state = seed >>> 0
  for (let i = result.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const j = state % (i + 1)
    const temporary = result[i]
    result[i] = result[j]
    result[j] = temporary
  }
  return result
}

// Synthetic fixture definition only. Actual committed IDs must be captured
// by the browser adapter, never inferred from these logical slots.
export function usageFixture(size) {
  require([10, 100, 500].includes(size))
  const projects = []
  for (let p = 1; p <= fixtureProjects; p += 1) {
    const environments = []
    for (let e = 1; e <= fixtureEnvironments; e += 1) {
      const variables = []
      for (let i = 0; i < size; i += 1) {
        // First half shared/equal, next quarter shared/different, final
        // quarter disjoint. Each environment starts with exactly size rows.
        const suffix = i >= Math.floor(size * 0.75) ? '_E' + e : ''
        const key = 'PERF_USAGE_' + String(i).padStart(4, '0') + suffix
        const value = 'synthetic-' + p + '-' + i + (i >= Math.floor(size / 2) ? '-' + e : '')
        variables.push({ key, value })
      }
      environments.push({ slot: e, variables })
    }
    projects.push({ slot: p, environments })
  }
  return projects
}

export function compileUsagePlan(input) {
  require(input !== null && typeof input === 'object' && Object.getPrototypeOf(input) === Object.prototype &&
    Object.keys(input).length === keys.length && keys.every(key => Object.hasOwn(input, key)))
  require(input.version === 1 && [1, 5].includes(input.workers) &&
    [10, 100, 500].includes(input.variablesPerEnvironment) &&
    (input.workers === 1 || input.variablesPerEnvironment !== 500) &&
    integer(input.blocksPerWorker, 1, 3) && integer(input.seed, 0, 0xffffffff) &&
    (integer(input.paceMs, 250, 2000) ||
      // Owner-approved exact U01-C disposable CI cadence; no general range expansion.
      (input.paceMs === 2050 && input.workers === 5 && input.variablesPerEnvironment === 10 &&
        input.blocksPerWorker === 3 && input.seed === 42 && input.warmupMs === 1000 && input.cooldownMs === 1000)) &&
    integer(input.warmupMs, 0, 60000) &&
    integer(input.cooldownMs, 0, 300000))
  const clipboard = input.workers === 1 ? 'serial' : 'disabled'
  const block = []
  for (const [family, count] of Object.entries(USAGE_WEIGHTS)) {
    for (let i = 0; i < count; i += 1) {
      let variant = family
      if (family === 'individual') {
        variant = clipboard === 'serial' ? ['reveal_hide', 'copy_key', 'copy_value'][i % 3] : 'reveal_hide'
      }
      if (family === 'browser_export') {
        variant = clipboard === 'serial' && i % 2 === 1 ? 'copy_all' : 'download'
      }
      block.push({ family, variant })
    }
  }
  const workers = []
  for (let worker = 1; worker <= input.workers; worker += 1) {
    const actions = []
    for (let index = 1; index <= input.blocksPerWorker; index += 1) {
      const seed = (input.seed ^ Math.imul(worker, 0x9e3779b1) ^ Math.imul(index, 0x85ebca6b)) >>> 0
      for (const entry of shuffled(block, seed)) {
        actions.push({ index: actions.length + 1, block: index, ...entry })
      }
    }
    workers.push({ worker, actions })
  }
  const fixture = usageFixture(input.variablesPerEnvironment)
  return {
    version: 1, kind: 'usage-plan', execution: 'offline-plan-only',
    config: Object.fromEntries(keys.map(key => [key, input[key]])),
    clipboard, fixture: {
      projectsPerWorker: fixtureProjects, environmentsPerProject: fixtureEnvironments,
      variablesPerEnvironment: input.variablesPerEnvironment,
      totalInitialVariables: input.workers * fixtureProjects * fixtureEnvironments * input.variablesPerEnvironment,
      logicalSha256: createHash('sha256').update(JSON.stringify(fixture)).digest('hex'),
    },
    phases: USAGE_PHASES.map(name => ({ name, measured: name === 'measure' })),
    countsPerBlock: { ...USAGE_WEIGHTS },
    totalPlannedActions: input.workers * input.blocksPerWorker * 100,
    workers,
  }
}
