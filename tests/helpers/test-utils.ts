import { describe } from 'bun:test'

const { BUN_HEAVY_TESTS: asked } = process.env

/** `describe`, for a slow suite: it runs unless `BUN_HEAVY_TESTS` says otherwise, as `false` does. */
export const heavy = describe.if(!asked || /^\s*(1|t|true)\s*$/i.test(asked))
