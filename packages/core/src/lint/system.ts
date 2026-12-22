import type { SceneGraph, Variable } from '@kalka/scene-graph'

import type { ComponentCatalog } from './components'
import type { BindVariableFix, Finding, LintFixProperty, LintMessageData } from './types'
import { nearestValue } from './utils'

/** A number variable of the design system, with its value in the default mode. */
export interface SystemNumber {
  id: string
  name: string
  value: number
}

export type NumberUse = 'spacing' | 'radius' | 'fontSize'

/** How a number variable says what it is for: by scope or, when it has none, in its name. */
const NUMBER_USES: Record<NumberUse, { scope: string; name: RegExp }> = {
  spacing: { scope: 'GAP', name: /\b(?:gap|gutter|padding|space|spacing)\b/i },
  radius: { scope: 'CORNER_RADIUS', name: /\b(?:corner|radii|radius|rounded)\b/i },
  fontSize: { scope: 'FONT_SIZE', name: /\b(?:(?:font|text)[\s-]?size|type[\s-]?scale)\b/i }
}

function isFor(variable: Variable, use: NumberUse): boolean {
  const scopes: readonly string[] = variable.scopes ?? []
  const { scope, name } = NUMBER_USES[use]
  const scoped = scopes.length > 0 && !scopes.includes('ALL_SCOPES')
  return scoped ? scopes.includes(scope) : name.test(variable.name)
}

const channel = (value: number) => Math.round(Math.min(Math.max(value || 0, 0), 1) * 255)

/** A color as one 24-bit number: two colors with the same one are written with the same hex. */
function colorKey(color: { r: number; g: number; b: number }): number {
  return (channel(color.r) << 16) | (channel(color.g) << 8) | channel(color.b)
}

/** What rules hold a document to: its variables, by what they are for, and its components. */
export class DesignSystem {
  readonly spacing: SystemNumber[] = []
  readonly radius: SystemNumber[] = []
  readonly fontSize: SystemNumber[] = []
  /** Whether there are number or text variables, one of which text could be bound to. */
  readonly hasTypeTokens: boolean
  private readonly colors = new Map<number, Variable>()

  constructor(
    graph: SceneGraph,
    /** The document's components, when a rule reads them. */
    readonly components: ComponentCatalog | null
  ) {
    let typeTokens = false
    for (const variable of graph.variables.values()) {
      if (variable.type === 'COLOR') this.addColor(graph, variable)
      if (variable.type === 'FLOAT') this.addNumber(graph, variable)
      typeTokens ||= variable.type === 'FLOAT' || variable.type === 'STRING'
    }
    this.hasTypeTokens = typeTokens
  }

  /** The first opaque color variable that looks like `color`. */
  colorVariable(color: { r: number; g: number; b: number }): Variable | undefined {
    return this.colors.size > 0 ? this.colors.get(colorKey(color)) : undefined
  }

  private addColor(graph: SceneGraph, variable: Variable): void {
    const color = graph.resolveColorVariable(variable.id)
    if (!color || color.a < 1) return
    const key = colorKey(color)
    if (!this.colors.has(key)) this.colors.set(key, variable)
  }

  private addNumber(graph: SceneGraph, variable: Variable): void {
    const value = graph.resolveNumberVariable(variable.id)
    if (value === undefined) return
    const { id, name } = variable
    for (const use of ['spacing', 'radius', 'fontSize'] as const)
      if (isFor(variable, use)) this[use].push({ id, name, value })
  }
}

/**
 * Everything a {@link DesignSystem} reads of the variables, as text to compare: variables change
 * without an event that says which, so a kept check looks here for whether any did.
 */
export function variablesFingerprint(graph: SceneGraph): string {
  const variables = Array.from(graph.variables.values(), (variable) => [
    variable.id,
    variable.type,
    variable.name,
    variable.collectionId,
    variable.scopes,
    variable.valuesByMode
  ])
  const collections = Array.from(graph.variableCollections.values(), (collection) => [
    collection.id,
    collection.defaultModeId,
    collection.modes
  ])
  return JSON.stringify([variables, collections, [...graph.activeMode]])
}

interface HeldValue {
  property: LintFixProperty
  /** What messages call the property, and how they start with it. */
  label: string
  subject?: string
  value: number
  data: LintMessageData
  /** What to look for in the system, when it is not the value itself. */
  wanted?: number
}

/**
 * Holds a layer's number to the variables meant for it. A variable with that value can be bound
 * and the design stays as it is; otherwise the nearest one is suggested, which changes it.
 */
export function heldToSystem(held: HeldValue, variables: readonly SystemNumber[]): Finding {
  const { property, label, subject = label, value, wanted = value } = held
  const bindTo = (variable: SystemNumber, sets: boolean): BindVariableFix => ({
    kind: 'bind-variable',
    path: property,
    variableId: variable.id,
    variableName: variable.name,
    ...(sets ? { value: variable.value } : {})
  })

  const same = variables.find((variable) => Math.abs(variable.value - wanted) < 0.01)
  if (same)
    return {
      message: `${subject} ${value}px matches variable "${same.name}"`,
      suggest: `Bind ${label} to "${same.name}"`,
      data: { ...held.data, variableName: same.name },
      // A pill looks the same with the system's full radius, whose number it then takes.
      fix: bindTo(same, property === 'cornerRadius' && same.value !== value)
    }

  const values = variables.map((variable) => variable.value)
  const closest = nearestValue(wanted, values)
  const nearest = variables.find((variable) => variable.value === closest)
  return {
    message: `${subject} ${value}px is not in the design system`,
    suggest: nearest && `Use "${nearest.name}" (${nearest.value}px)`,
    data: { ...held.data, system: 1 },
    suggestions: nearest && [bindTo(nearest, true)]
  }
}
