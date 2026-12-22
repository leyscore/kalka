import { generateId } from '@kalka/scene-graph'
import type { Color, SceneGraph, Variable, VariableType, VariableValue } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'
import { BLACK } from '@kalka/scene-graph/constants'

import type { PenDocument, PenTheme, PenThemedValue, PenValue, PenVariable } from './document'

/** Whether a value names a variable, as `$name`. */
export function isVarRef(value: unknown): value is string {
  return typeof value === 'string' && /^\$./s.test(value)
}

interface ValueType {
  type: VariableType
  /** What a variable without values stands for. */
  empty: VariableValue
}

const TEXT: ValueType = { type: 'STRING', empty: '' }
/** The types Kalka reads as they are; it keeps any other as text. */
const VALUE_TYPES = new Map<string, ValueType>([
  ['color', { type: 'COLOR', empty: BLACK }],
  ['number', { type: 'FLOAT', empty: 0 }]
])
const valueType = ({ type }: PenVariable) => VALUE_TYPES.get(type) ?? TEXT

/** Which mode a theme's choice stands for: a theme and its choice, as one key. */
const modeKey = (theme: string, choice: string) => `${theme}:${choice}`

/** The one theme whose choices Kalka reads from a node or a value. */
const firstChoice = (theme: PenTheme) => Object.entries(theme).at(0)

function themedValues({ value }: PenVariable): PenThemedValue[] {
  if (Array.isArray(value)) return value
  return [typeof value === 'object' ? value : { value }]
}

function convertValue(value: PenValue, type: VariableType): VariableValue {
  if (type === 'STRING') return String(value)
  return type === 'COLOR' && typeof value === 'string' ? parseColor(value) : value
}

function isColor(value: VariableValue | undefined): value is Color {
  return typeof value === 'object' && 'r' in value
}

/**
 * A document's variables, added to the graph as one collection with a mode for each choice of
 * the first theme, and what they stand for while its nodes are read.
 */
export class PenVariables {
  private readonly byName = new Map<string, Variable>()
  private readonly modes = new Map<string, string>()
  private readonly collectionId = generateId()
  private readonly defaultMode: string
  private activeMode: string

  constructor(
    private readonly graph: SceneGraph,
    { variables = {}, themes = {} }: PenDocument
  ) {
    const [theme, choices] = Object.entries(themes).at(0) ?? ['', []]
    const names = choices.length > 0 ? choices : ['Default']
    const modes = names.map((name) => ({ modeId: generateId(), name }))
    for (const { modeId, name } of modes) this.modes.set(modeKey(theme, name), modeId)
    this.defaultMode = modes[0].modeId
    this.activeMode = this.defaultMode

    graph.addCollection({
      id: this.collectionId,
      name: 'Variables',
      modes,
      defaultModeId: this.defaultMode,
      variableIds: []
    })
    for (const [name, variable] of Object.entries(variables)) {
      const converted: Variable = {
        id: generateId(),
        name,
        type: valueType(variable).type,
        collectionId: this.collectionId,
        valuesByMode: this.valuesByMode(
          variable,
          modes.map(({ modeId }) => modeId)
        ),
        description: '',
        hiddenFromPublishing: false
      }
      graph.addVariable(converted)
      this.byName.set(name, converted)
    }
  }

  private valuesByMode(variable: PenVariable, modes: readonly string[]) {
    const { type, empty } = valueType(variable)
    const given = new Map<string | undefined, VariableValue>()
    for (const { value, theme } of themedValues(variable)) {
      const choice = theme && firstChoice(theme)
      const mode = choice ? this.modes.get(modeKey(...choice)) : this.defaultMode
      given.set(mode, convertValue(value, type))
    }
    // A mode without a value of its own has the default mode's.
    const fallback = given.get(this.defaultMode) ?? empty
    return Object.fromEntries(modes.map((mode) => [mode, given.get(mode) ?? fallback]))
  }

  /** Makes variables stand for their values in a node's theme, until another node names one. */
  activate(theme: PenTheme): void {
    const choice = firstChoice(theme)
    const mode = choice && this.modes.get(modeKey('theme', choice[1]))
    if (!mode) return
    this.activeMode = mode
    this.graph.activeMode.set(this.collectionId, mode)
  }

  private named(reference: string): Variable | undefined {
    return this.byName.get(reference.slice(1))
  }

  private active(reference: string): VariableValue | undefined {
    return this.named(reference)?.valuesByMode[this.activeMode]
  }

  /** A colour as it is written, or what the variable it names stands for. */
  color(value: string): Color {
    const found = isVarRef(value) ? this.active(value) : value
    if (isColor(found)) return found
    if (typeof found === 'number') return BLACK
    return parseColor(typeof found === 'string' ? found : value)
  }

  /** A number, one written as text, or a variable; zero for anything else. */
  number(value: PenValue): number {
    const found = isVarRef(value) ? this.active(value) : Number(value)
    return (typeof found === 'number' && found) || 0
  }

  text(value: string): string {
    if (!isVarRef(value)) return value
    const found = this.active(value)
    return typeof found === 'string' ? found : ''
  }

  /** The links from a layer's fields to the variables their values name. */
  bindings(values: Record<string, unknown>): Record<string, string> {
    return Object.fromEntries(
      Object.entries(values).flatMap(([field, value]) => {
        const variable = isVarRef(value) && this.named(value)
        return variable ? [[field, variable.id]] : []
      })
    )
  }

  /** The colour a bound field shows in the default mode, or undefined if it is no colour. */
  defaultColor(variableId: string): Color | undefined {
    const value = this.graph.variables.get(variableId)?.valuesByMode[this.defaultMode]
    return isColor(value) ? value : undefined
  }
}
