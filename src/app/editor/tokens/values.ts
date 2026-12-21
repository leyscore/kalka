import { variableUnit } from '@kalka/dom-css/export'
import {
  tokenNumberFromUnit,
  tokenNumberInUnit,
  type Color,
  type Fill,
  type Variable,
  type VariableValue
} from '@kalka/scene-graph'

type StoredValue = VariableValue | undefined

/** The variable a value points at, when it is an alias. */
export function aliasTarget(value: StoredValue): string | undefined {
  return typeof value === 'object' && 'aliasId' in value ? value.aliasId : undefined
}

export function colorValue(value: StoredValue): Color | undefined {
  return typeof value === 'object' && 'r' in value ? value : undefined
}

/** The fill a color is previewed with. */
export function solidFill(color: Color): Fill {
  return { type: 'SOLID', visible: true, opacity: color.a, color }
}

/** Six decimals hide the noise of a unit conversion: 10px in rem is `0.625`, not `0.62500001`. */
const UNIT_DECIMALS = 6

/** What a text field shows for a number or a text, a number counted in the token's unit. */
export function tokenValueText(variable: Variable, value: StoredValue): string {
  if (value === undefined || typeof value === 'object') return ''
  if (typeof value !== 'number') return String(value)
  const amount = tokenNumberInUnit(value, variableUnit(variable))
  return String(Number(amount.toFixed(UNIT_DECIMALS)))
}

/** The value typed in that field, or undefined when a number token was not given a number. */
export function parseTokenValueText(variable: Variable, text: string): VariableValue | undefined {
  if (variable.type === 'STRING') return text
  const amount = text.trim() === '' ? Number.NaN : Number(text)
  if (variable.type !== 'FLOAT' || !Number.isFinite(amount)) return undefined
  return tokenNumberFromUnit(amount, variableUnit(variable))
}
