import { isUnsupportedVariableValue, type Variable, type VariableValue } from '@kalka/scene-graph'
import { cssColor } from '@kalka/scene-graph/css-model'

import { variableNamespace } from './names'
import { tokenNumberToCSS, variableUnit } from './values'

/** The variable a value points at instead of holding one itself. */
export function aliasTarget(value: VariableValue | undefined): string | undefined {
  return typeof value === 'object' && 'aliasId' in value ? value.aliasId : undefined
}

const ESCAPES = new Map([
  ['\\', '\\\\'],
  ['"', '\\"'],
  ['\n', '\\a ']
])

function quoted(text: string): string {
  return `"${text.replaceAll(/[\\"\n]/g, (character) => ESCAPES.get(character) ?? character)}"`
}

/** A value of the variable's own type, or undefined when it is of another. */
function literal(variable: Variable, value: VariableValue): string | undefined {
  switch (variable.type) {
    case 'COLOR':
      return typeof value === 'object' && 'r' in value ? cssColor(value) : undefined
    case 'FLOAT':
      return typeof value === 'number' ? tokenNumberToCSS(value, variableUnit(variable)) : undefined
    case 'STRING':
      if (typeof value !== 'string') return undefined
      // A font family is a list of names, already in CSS's own notation.
      return variableNamespace(variable) === 'font' ? value : quoted(value)
    default:
      return undefined
  }
}

/** Either the CSS for a token in a mode, or the end of a sentence saying why there is none. */
export type TokenText = { css: string } | { problem: string }

/** Writes what a variable holds in a mode. `names` gives each variable's custom property. */
export function tokenText(
  variable: Variable,
  modeId: string,
  value: VariableValue | undefined,
  names: ReadonlyMap<string, string>
): TokenText {
  const authored = variable.expressions?.[modeId]
  if (authored) return { css: authored.css }
  if (value === undefined) return { problem: 'has no value in this mode' }
  const aliased = aliasTarget(value)
  if (aliased !== undefined) {
    const name = names.get(aliased)
    return name ? { css: `var(--${name})` } : { problem: 'aliases a variable that does not exist' }
  }
  if (isUnsupportedVariableValue(value))
    return { problem: `uses a ${value.function} expression Kalka cannot compute` }
  const css = literal(variable, value)
  if (css !== undefined) return { css }
  return {
    problem:
      variable.type === 'BOOLEAN'
        ? 'is a boolean, which CSS has no value for'
        : 'has a value that does not match its type'
  }
}
