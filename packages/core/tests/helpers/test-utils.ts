import { describe } from 'bun:test'

// The slowest tests run unless BUN_HEAVY_TESTS is set to something other than 1, t or true.
export const runsHeavyTests = process.env.BUN_HEAVY_TESTS
  ? ['1', 't', 'true'].includes(process.env.BUN_HEAVY_TESTS.trim().toLowerCase())
  : true

export const heavy = describe.if(runsHeavyTests)

// Opening or saving a large `.fig` can take longer than Bun allows a test by default.
export const HEAVY_TEST_TIMEOUT_MS = 30_000
