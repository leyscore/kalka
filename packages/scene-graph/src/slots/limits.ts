import type { SceneGraph } from '../index'
import type { ComponentPropertyDefinition, SceneNode } from '../types'

/** What is wrong with a slot's layers, in the words of Figma's plugin API. */
export type SlotLimitViolation = 'BELOW_MIN' | 'ABOVE_MAX' | 'HAS_NON_PREFERRED'

/** Whether a slot prefers a component, which it can list by id or by either of its keys. */
export function isPreferredComponent(
  component: SceneNode | undefined,
  preferredValues: readonly string[] = []
): boolean {
  if (!component) return false
  const { id, componentKey, sourceLibraryKey } = component
  return preferredValues.some(
    (value) => value !== '' && [id, componentKey, sourceLibraryKey].includes(value)
  )
}

/** The layers that a slot refuses, which it only does if set to take nothing but what it prefers. */
export function nonPreferredLayers(
  graph: SceneGraph,
  { slotSettings, preferredValues }: ComponentPropertyDefinition,
  content: readonly SceneNode[]
): SceneNode[] {
  if (!slotSettings?.allowPreferredValuesOnly) return []
  return content.filter(({ type, componentId }) => {
    const component = type === 'INSTANCE' && componentId ? graph.getNode(componentId) : undefined
    return !isPreferredComponent(component, preferredValues)
  })
}

export function slotLimitViolations(
  graph: SceneGraph,
  definition: ComponentPropertyDefinition,
  content: readonly SceneNode[]
): SlotLimitViolation[] {
  const { minChildren = 0, maxChildren = Infinity } = definition.slotSettings ?? {}
  const violations: SlotLimitViolation[] = []
  if (content.length < minChildren) violations.push('BELOW_MIN')
  else if (content.length > maxChildren) violations.push('ABOVE_MAX')
  const refused = nonPreferredLayers(graph, definition, content)
  return refused.length > 0 ? [...violations, 'HAS_NON_PREFERRED'] : violations
}
