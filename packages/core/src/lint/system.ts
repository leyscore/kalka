import type { SceneGraph, Variable } from '@kalka/scene-graph'

import { componentSignature } from '#core/design-system/components'

import type { LintFix, LintVariables, SystemComponent, SystemNumber } from './types'
import { nearestValue } from './utils'

type SystemNumbers = NonNullable<LintVariables['numbers']>
type NumberKind = keyof SystemNumbers

const SCOPE_KINDS: ReadonlyArray<readonly [string, NumberKind]> = [
  ['GAP', 'spacing'],
  ['CORNER_RADIUS', 'radius'],
  ['FONT_SIZE', 'fontSize']
]

const NAME_KINDS: ReadonlyArray<readonly [RegExp, NumberKind]> = [
  [/\b(spacing|space|gap|gutter|padding)\b/i, 'spacing'],
  [/\b(radius|radii|rounded|corner)\b/i, 'radius'],
  [/\b(font[\s-]?size|text[\s-]?size|type[\s-]?scale)\b/i, 'fontSize']
]

/** What a number variable is for: its scopes say, or else its name. */
function numberKinds(variable: Variable): NumberKind[] {
  const scopes = variable.scopes ?? []
  if (scopes.length > 0 && !scopes.includes('ALL_SCOPES'))
    return SCOPE_KINDS.filter(([scope]) => scopes.some((own) => own === scope)).map(
      ([, kind]) => kind
    )
  return NAME_KINDS.filter(([pattern]) => pattern.test(variable.name)).map(([, kind]) => kind)
}

export function describeSystemNumbers(graph: SceneGraph): SystemNumbers {
  const numbers: Record<NumberKind, SystemNumber[]> = { spacing: [], radius: [], fontSize: [] }
  for (const variable of graph.variables.values()) {
    if (variable.type !== 'FLOAT') continue
    const kinds = numberKinds(variable)
    if (kinds.length === 0) continue
    const value = graph.resolveNumberVariable(variable.id)
    if (value === undefined) continue
    for (const kind of kinds) numbers[kind].push({ id: variable.id, name: variable.name, value })
  }
  return numbers
}

export function describeComponents(graph: SceneGraph): SystemComponent[] {
  const components: SystemComponent[] = []
  for (const node of graph.getAllNodes()) {
    if (node.type !== 'COMPONENT' || node.childIds.length === 0) continue
    components.push({ id: node.id, name: node.name, signature: componentSignature(graph, node) })
  }
  return components
}

/** A key that changes when the components or what their copies look like change. */
export function componentsKey(components: readonly SystemComponent[]): string {
  return components.map((component) => `${component.id}:${component.signature}`).join('\n')
}

/**
 * Where a value stands against the system's variables: the variable it matches, so binding
 * keeps the design, or else the nearest one, which changes it.
 */
export function systemMatch(
  value: number,
  system: readonly SystemNumber[],
  candidates: (entry: SystemNumber) => boolean = () => true
): { exact: SystemNumber } | { nearest: SystemNumber | null } {
  const usable = system.filter(candidates)
  const exact = usable.find((entry) => Math.abs(entry.value - value) < 0.01)
  if (exact) return { exact }
  const best = nearestValue(
    value,
    usable.map((entry) => entry.value)
  )
  return { nearest: usable.find((entry) => entry.value === best) ?? null }
}

export function bindFix(path: string, variable: SystemNumber, changesValue: boolean): LintFix {
  return {
    kind: 'bind-variable',
    path,
    variableId: variable.id,
    variableName: variable.name,
    ...(changesValue ? { value: variable.value } : {})
  }
}
