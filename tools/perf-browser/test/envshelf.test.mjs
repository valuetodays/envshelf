import { test } from 'node:test'
import { verifyFixture } from './envshelf-fixture.mjs'
import { FULL_CASE_IDS, registerFixtureCases } from './envshelf-cases.mjs'

// The existing default command always runs all eight fixtures.
registerFixtureCases(test, verifyFixture, FULL_CASE_IDS)
