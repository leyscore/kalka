import {
  tokenNumberInUnit,
  type TokenUnit,
  type Variable,
  type VariableScope
} from '@kalka/scene-graph'

import { variableNamespace } from './names'

/** Scopes whose numbers are ratios, weights or axis positions rather than lengths. */
const PLAIN_NUMBER_SCOPES = new Set<VariableScope>(['OPACITY', 'FONT_STYLE', 'FONT_VARIATIONS'])

/**
 * What a token's numbers are followed by in CSS. The document may say so itself; otherwise a
 * number is in pixels, as on the canvas, unless its scopes or its name mark it as a plain one.
 */
export function variableUnit(variable: Variable): TokenUnit {
  if (variable.type !== 'FLOAT') return 'none'
  if (variable.unit) return variable.unit
  const plain =
    (variable.scopes?.length && variable.scopes.every((it) => PLAIN_NUMBER_SCOPES.has(it))) ||
    variableNamespace(variable) === 'font-weight'
  return plain ? 'none' : 'px'
}

/** Enough decimals for `rem` to hold any multiple of 1/1024px exactly, and no float noise. */
const DECIMALS = 6

/** A stored number as CSS: 24 is `1.5rem` in rem and 150 is `150ms` in ms. Zero needs no unit. */
export function tokenNumberToCSS(value: number, unit: TokenUnit): string {
  const amount = Number(tokenNumberInUnit(value, unit).toFixed(DECIMALS))
  return amount === 0 || unit === 'none' ? String(amount) : `${amount}${unit}`
}
