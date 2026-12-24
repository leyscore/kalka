import type { SceneGraph } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

/** Registered globally, so references made by another copy of this package are recognized. */
const REFERENCE = Symbol.for('kalka.variable')

type VariableValue = string | number | Color

/** A document variable referred to by ID or name, with a value to use when it has none. */
export interface DesignVariable {
  [REFERENCE]: true
  id?: string
  name: string
  value?: VariableValue
}

export type VarDef = string | Partial<Pick<DesignVariable, 'id' | 'name' | 'value'>>

export function isVariable(value: unknown): value is DesignVariable {
  return typeof value === 'object' && value !== null && REFERENCE in value
}

/** Refers to a document variable: `designVar('Brand')`, or by `{ id, name, value }`. */
export function designVar(def: VarDef, value?: VariableValue): DesignVariable {
  // A lone string is an ID or a name; which one is known once there is a graph to look in.
  const given = typeof def === 'string' ? { id: def, value } : def
  const name = ('name' in given ? given.name : undefined) ?? given.id ?? ''
  return { [REFERENCE]: true, id: given.id, name, value: given.value }
}

/** Refers to several variables at once, under the names a design uses for them. */
export function defineVars<Defs extends Record<string, VarDef>>(
  defs: Defs
): Record<keyof Defs, DesignVariable> {
  const references = Object.entries(defs).map(([key, def]) => [key, designVar(def)] as const)
  return Object.fromEntries(references) as Record<keyof Defs, DesignVariable>
}

/** Finds the variables references mean in a document whose variables stay the same meanwhile. */
export class VariableIndex {
  /** The first variable answering to each name or ID, built when a reference first needs it. */
  private byLabel: Map<string, string> | undefined

  constructor(private readonly graph: SceneGraph) {}

  /** The ID of the variable meant, or the ID the reference has when the document lacks it. */
  idOf({ id, name }: DesignVariable): string | undefined {
    if (id && (!name || this.graph.variables.has(id))) return id
    this.byLabel ??= this.label()
    return this.byLabel.get(name) ?? id
  }

  private label(): Map<string, string> {
    const labels = new Map<string, string>()
    for (const variable of this.graph.variables.values()) {
      for (const label of [variable.name, variable.id])
        if (!labels.has(label)) labels.set(label, variable.id)
    }
    return labels
  }
}
