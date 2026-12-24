import { parseArgs } from 'node:util'

import * as v from 'valibot'

import { TARGET_NAMES } from './config.ts'
import { checkBrandAssets, ensureBrandAssets } from './generate.ts'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { force: { type: 'boolean' }, target: { type: 'string', multiple: true } }
})
const CommandLine = v.object({
  command: v.optional(
    v.strictTuple([
      v.picklist(
        ['check', 'generate'],
        'Usage: brand [generate|check] [--target web|docs] [--force]'
      )
    ]),
    ['generate']
  ),
  targets: v.optional(v.array(v.picklist(TARGET_NAMES)), [...TARGET_NAMES])
})
const {
  command: [command],
  targets
} = v.parse(CommandLine, {
  command: positionals.length > 0 ? positionals : undefined,
  targets: values.target
})
await (command === 'check'
  ? checkBrandAssets(targets)
  : ensureBrandAssets(targets, { force: values.force }))
