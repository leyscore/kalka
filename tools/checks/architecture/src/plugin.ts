import { boundaries } from './rules/boundaries.ts'
import { componentContents } from './rules/components.ts'
import { placements } from './rules/placement.ts'

/** Kalka's own architecture rules, all enforced by `steiger.config.ts`. */
export const architecture = {
  meta: { name: 'kalka-architecture', version: '1.0.0' },
  ruleDefinitions: [...placements, ...boundaries, ...componentContents]
}
