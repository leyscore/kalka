import { variableUnit } from '@kalka/dom-css/export'
import type { Color, Variable } from '@kalka/scene-graph'
import { colorToHex } from '@kalka/scene-graph/color'

import type { DesignTokenType } from './types'

/** A number without float noise such as `0.30000000000000004`; six decimals hold all that shows. */
export function trimNumber(value: number): number {
  return Number(value.toFixed(6))
}

/** A number's token type by the unit its variable has; any other unit leaves a plain number. */
const TYPE_BY_UNIT: Partial<Record<string, DesignTokenType>> = {
  px: 'dimension',
  rem: 'dimension',
  ms: 'duration',
  s: 'duration'
}

/** The type a variable is written as, among those Figma's import accepts. */
export function variableTokenType(variable: Variable): DesignTokenType {
  switch (variable.type) {
    case 'COLOR':
      return 'color'
    case 'STRING': {
      const { scopes = [] } = variable
      const isFont = scopes.length > 0 && scopes.every((scope) => scope === 'FONT_FAMILY')
      return isFont ? 'fontFamily' : 'string'
    }
    case 'FLOAT':
      return TYPE_BY_UNIT[variableUnit(variable)] ?? 'number'
    default:
      return 'number'
  }
}

/** A color in sRGB, with the hex code tools show beside it. */
export function colorTokenValue(color: Color) {
  return {
    colorSpace: 'srgb',
    components: [color.r, color.g, color.b].map(trimNumber),
    alpha: trimNumber(color.a),
    hex: colorToHex(color).toLowerCase()
  }
}

/** A length in canvas pixels, the unit variables hold and Figma reads. */
export function dimensionTokenValue(px: number) {
  return { value: trimNumber(px), unit: 'px' }
}

/** What a variable holds itself, as opposed to by alias, in the shape of its token type. */
export function literalTokenValue(
  variable: Variable,
  value: Color | number | string | boolean
): unknown {
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return Number(value)
  if (typeof value === 'object') return colorTokenValue(value)
  const type = variableTokenType(variable)
  if (type === 'dimension') return dimensionTokenValue(value)
  if (type !== 'duration') return trimNumber(value)
  // Seconds are the only unit of time Figma reads.
  const seconds = variableUnit(variable) === 'ms' ? value / 1000 : value
  return { value: trimNumber(seconds), unit: 's' }
}
