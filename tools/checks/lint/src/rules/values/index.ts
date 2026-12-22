import type { RuleSet } from '#lint/rule.ts'

import { noHandRolledBase64 } from './base64.ts'
import { preferEsToolkit } from './collections.ts'
import { noModuleMocking } from './module-mocking.ts'
import { noUnvalidatedJSONParse } from './parsed-json.ts'
import { noReduceAccumulatorCopy } from './reducer-copies.ts'
import { noWidenThenAssert } from './widening.ts'

/** Rules that follow a value through its bindings rather than looking at one expression. */
export const valueRules: RuleSet = {
  'no-hand-rolled-base64': noHandRolledBase64,
  'no-unvalidated-json-parse': noUnvalidatedJSONParse,
  'prefer-es-toolkit': preferEsToolkit,
  'no-module-mocking': noModuleMocking,
  'no-reduce-accumulator-copy': noReduceAccumulatorCopy,
  'no-widen-then-assert': noWidenThenAssert
}
