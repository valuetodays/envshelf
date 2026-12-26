// Closed test case registry. These are independent disposable fixtures, not
// inferred performance tiers. Preserve full legacy ordering, names and budgets.
export const FIXTURE_CASES = Object.freeze([
  Object.freeze({ id: 'standard', name: 'standalone driver against a disposable real EnvShelf HTTP target', timeout: 840000 }),
  Object.freeze({ id: 'large-fixture', name: 'larger usage correctness against a separate disposable real EnvShelf HTTP target', timeout: 840000 }),
  Object.freeze({ id: 'large-schedule', name: 'larger usage schedule against a separate disposable real EnvShelf HTTP target', timeout: 840000 }),
  Object.freeze({ id: 'measured-cohort', name: 'five measured browsers against a separate disposable real EnvShelf HTTP target', timeout: 840000 }),
  Object.freeze({ id: 'large-measured-cohort', name: 'five measured 100-variable browsers against a separate disposable real EnvShelf HTTP target', timeout: 2100000 }),
  Object.freeze({ id: 'u01-measured-cohort', name: 'U01-C three-block five-browser disposable integration', timeout: 1200000 }),
  Object.freeze({ id: 'u01-serial-measured-cohort', name: 'U01-B three-block single-browser disposable integration', timeout: 1500000 }),
  Object.freeze({ id: 'u02-export', name: 'U02 bounded machine dotenv export against disposable service', timeout: 180000 }),
])
export const FULL_CASE_IDS = Object.freeze(FIXTURE_CASES.map(item => item.id))

// Validate the entire explicit request before any fixture is registered.
// Canonical registry order is independent of caller argument order.
export function selectFixtureCases(ids) {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > FIXTURE_CASES.length) {
    throw new Error('INVALID_FIXTURE_CASE_SELECTION')
  }
  const requested = new Set()
  for (const id of ids) {
    if (typeof id !== 'string' || !FULL_CASE_IDS.includes(id) || requested.has(id)) {
      throw new Error('INVALID_FIXTURE_CASE_SELECTION')
    }
    requested.add(id)
  }
  return Object.freeze(FIXTURE_CASES.filter(item => requested.has(item.id)))
}

export function registerFixtureCases(registrar, runFixture, ids) {
  const selected = selectFixtureCases(ids)
  if (typeof registrar !== 'function' || typeof runFixture !== 'function') {
    throw new Error('INVALID_FIXTURE_CASE_REGISTRATION')
  }
  for (const item of selected) {
    registrar(item.name, { timeout: item.timeout }, () => runFixture(item.id))
  }
  return selected
}
