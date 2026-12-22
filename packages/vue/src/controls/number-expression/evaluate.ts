import { clamp } from 'es-toolkit/math'

import { calculateArithmetic } from '#vue/controls/number-expression/arithmetic'

/** Why what was typed in a number field is not a number. */
export type NumberExpressionError =
  | 'empty'
  | 'syntax'
  /** It divides by zero or grows out of range. */
  | 'non-finite'
  /** It starts with an operator, but the selected layers have different values. */
  | 'relative-requires-value'
  /** It is a percentage, but the field has no maximum to take it of. */
  | 'percent-requires-finite-max'

export type NumberExpressionResult =
  | { ok: false; error: NumberExpressionError }
  | { ok: true; value: number; kind: 'absolute' | 'relative' | 'percent' }

export interface NumberExpressionOptions {
  /** The field's value, which `*2` or `+8` starts from. */
  current: number
  max?: number
  /** Whether the field stands for several different values. */
  mixed?: boolean
}

const failed = (error: NumberExpressionError) => ({ ok: false, error }) as const

/**
 * The expression with decimal commas read as points: French, German and most European keyboards
 * type 12,5 for 12.5, and their numeric keypads type a comma.
 */
export function normalizeDecimalComma(expression: string): string {
  return expression.replaceAll(/,(?=\d)/g, '.')
}

/** Reads what was typed in a number field: 12.5, 96-12, (4+8)*2, +8 on the current value or 50%. */
export function evaluateNumberExpression(
  expression: string,
  { current, max = Infinity, mixed = false }: NumberExpressionOptions
): NumberExpressionResult {
  const typed = normalizeDecimalComma(expression).trim()
  if (!typed) return failed('empty')

  const isPercent = typed.endsWith('%')
  // A minus in front is a negative number, as in Figma: -12 typed over a value means -12, while
  // 96-12 subtracts.
  const isRelative = !isPercent && /^[+*/]/.test(typed)
  if (isPercent && !Number.isFinite(max)) return failed('percent-requires-finite-max')
  if (isRelative && mixed) return failed('relative-requires-value')
  if (isRelative && !Number.isFinite(current)) return failed('non-finite')

  let formula = typed
  if (isPercent) formula = typed.slice(0, -1)
  if (isRelative) formula = `(${current})${typed}`

  let value: number
  try {
    value = calculateArithmetic(formula)
  } catch {
    return failed('syntax')
  }
  if (isPercent && Number.isFinite(value)) value = (max * value) / 100
  if (!Number.isFinite(value)) return failed('non-finite')
  if (isPercent) return { ok: true, value, kind: 'percent' }
  return { ok: true, value, kind: isRelative ? 'relative' : 'absolute' }
}

export function clampNumberValue(value: number, min = -Infinity, max = Infinity): number {
  return clamp(value, min, max)
}

/** The value without the noise of binary fractions: 0.1 + 0.2 is 0.3. */
export function normalizeNumberValue(value: number): number {
  return Number.isFinite(value) ? Number(value.toPrecision(14)) : value
}

/** The value one step up or down: ten times the step with Shift, a tenth of it with Alt. */
export function stepNumberValue(
  value: number,
  direction: 1 | -1,
  step: number,
  { shiftKey = false, altKey = false }: { shiftKey?: boolean; altKey?: boolean } = {},
  min = -Infinity,
  max = Infinity
): number {
  const factor = (shiftKey ? 10 : 1) * (altKey ? 0.1 : 1)
  return clampNumberValue(normalizeNumberValue(value + direction * step * factor), min, max)
}
