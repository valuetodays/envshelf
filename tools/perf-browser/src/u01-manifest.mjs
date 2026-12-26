import { createHash } from 'node:crypto'
import { ProbeError } from './config.mjs'
import { compileUsagePlan } from './usage-plan.mjs'

// Only the four approved U01 profiles. The existing correctness compiler
// and its admission limits are unchanged except for the owner-approved exact U01-C cadence.
const profiles = Object.freeze({
  'U01-A': Object.freeze({ workers: 1, variablesPerEnvironment: 10 }),
  'U01-B': Object.freeze({ workers: 1, variablesPerEnvironment: 100 }),
  'U01-C': Object.freeze({ workers: 5, variablesPerEnvironment: 10 }),
  'U01-D': Object.freeze({ workers: 5, variablesPerEnvironment: 100 }),
})
const keys = ['version', 'profile', 'blocksPerWorker', 'seed', 'paceMs', 'warmupMs',
  'cooldownMs', 'targetMeasureMs', 'measureLimitMs', 'target', 'monitor']
const targetKeys = ['scope', 'originSha256', 'imageDigest', 'revision', 'volumeSha256']
const monitorKeys = ['originSha256', 'labelsSha256']
const requirements = Object.freeze([
  'OWNER_AUTHORIZED_ISOLATED_TARGET',
  'OWNER_AUTHORIZED_WORKLOAD',
  'EXACT_TARGET_IMAGE_REVISION_AND_VOLUME_IDENTITY',
  'FRESH_VOLUME_NO_PRODUCTION_DATA',
  'HEALTH_SCHEMA_AND_RUNTIME_COMPATIBILITY',
  'INDEPENDENT_SYNTHETIC_ACCOUNTS',
  'EXACT_ID_OWNERSHIP_JOURNAL_AND_RECOVERY',
  'DRIVER_BROWSER_HOST_AND_TIME_SYNC',
  'NO_CONCURRENT_WORKLOAD_OR_BACKUP',
  'READ_ONLY_PROMETHEUS_EXACT_LABELS_AND_COVERAGE',
  'BOUNDED_CALIBRATION_BEFORE_MEASURE',
  'COMPLETE_BLOCKS_AND_SAFE_CLEANUP',
])

function require(condition) {
  if (!condition) {
    throw new ProbeError('INVALID_U01_MANIFEST')
  }
}

function exact(value, fields) {
  require(value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === fields.length && fields.every(key => {
      const desc = Object.getOwnPropertyDescriptor(value, key)
      return desc?.enumerable === true && Object.hasOwn(desc, 'value')
    }))
  return Object.fromEntries(fields.map(key => [key, value[key]]))
}

function integer(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max
}

function digest(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
}

function sha256(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

// Pure validation and compilation. A syntactically valid fingerprint is
// not verification of any target; no environment, network or browser access.
export function compileU01Manifest(input) {
  const config = exact(input, keys)
  require(config.version === 1 && typeof config.profile === 'string' && Object.hasOwn(profiles, config.profile))
  require(integer(config.targetMeasureMs, 600000, 900000) &&
    integer(config.measureLimitMs, config.targetMeasureMs, 900000))
  const target = exact(config.target, targetKeys)
  require(target.scope === 'isolated-disposable' && digest(target.originSha256) &&
    typeof target.imageDigest === 'string' && /^sha256:[a-f0-9]{64}$/.test(target.imageDigest) &&
    typeof target.revision === 'string' && /^[a-f0-9]{40}$/.test(target.revision) && digest(target.volumeSha256))
  const monitor = exact(config.monitor, monitorKeys)
  require(digest(monitor.originSha256) && digest(monitor.labelsSha256))

  let plan
  try {
    plan = compileUsagePlan({ version: 1, ...profiles[config.profile], blocksPerWorker: config.blocksPerWorker,
      seed: config.seed, paceMs: config.paceMs, warmupMs: config.warmupMs, cooldownMs: config.cooldownMs })
  } catch {
    throw new ProbeError('INVALID_U01_MANIFEST')
  }
  const actionsPerWorker = plan.config.blocksPerWorker * 100
  const minimumPacingMs = (actionsPerWorker - 1) * plan.config.paceMs
  require(minimumPacingMs < config.measureLimitMs)
  const projects = plan.config.workers * plan.fixture.projectsPerWorker
  const environments = projects * plan.fixture.environmentsPerProject
  const initialVariables = plan.fixture.totalInitialVariables
  // One temporary Variable for each write and two for each additive import.
  const temporaryVariables = plan.config.workers * plan.config.blocksPerWorker *
    (plan.countsPerBlock.variable_write + 2 * plan.countsPerBlock.import)
  const manifest = {
    version: 1, kind: 'u01-manifest', execution: 'offline-manifest-only', profile: config.profile,
    authorization: 'NOT_GRANTED', target, monitor,
    preflight: { status: 'REQUIRED_NOT_RUN', requirements: [...requirements] },
    measurement: {
      targetMs: config.targetMeasureMs, admissionLimitMs: config.measureLimitMs,
      requiredMeasuredRangeMs: [600000, 900000], minimumPacingMs,
      calibration: 'REQUIRED_NOT_RUN', completeBlocksRequired: true,
    },
    ownership: { projects, environments, initialVariables, temporaryVariables,
      historicalVariables: initialVariables + temporaryVariables },
    planSha256: sha256(plan), plan,
  }
  return { ...manifest, manifestSha256: sha256(manifest) }
}
