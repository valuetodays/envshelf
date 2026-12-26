import { test } from 'node:test'
import { selectFixtureCases, registerFixtureCases } from './envshelf-cases.mjs'

// Explicit CLI arguments only. No ambient environment option affects the
// legacy full entry. Reject unknown/empty/duplicate input before loading the
// fixture implementation or registering anything.
const ids = process.argv.slice(2)
const selected = selectFixtureCases(ids)
console.log(JSON.stringify({ kind: 'envshelf-fixture-selection', caseIds: selected.map(item => item.id) }))
const { verifyFixture } = await import('./envshelf-fixture.mjs')
registerFixtureCases(test, verifyFixture, ids)
