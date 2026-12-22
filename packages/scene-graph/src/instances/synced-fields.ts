import { pickBy } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '../'
import { copyEffects, copyFills, copyStrokes, copyStyleRuns } from '../copy'
import { INSTANCE_SYNC_FIELD_OWNERS } from './fields'
import type { KeptFields } from './kept-fields'

/** Fields of a layer for another to have, with lists and objects of its own. */
export function copiedFields(
  source: SceneNode,
  fields: readonly (keyof SceneNode)[]
): Partial<SceneNode> {
  const copied: Partial<SceneNode> = {}
  for (const field of fields) {
    switch (field) {
      // These are in most layers, and quicker to copy by what is known of them.
      case 'fills':
        copied.fills = copyFills(source.fills)
        break
      case 'strokes':
        copied.strokes = copyStrokes(source.strokes)
        break
      case 'effects':
        copied.effects = copyEffects(source.effects)
        break
      case 'styleRuns':
        copied.styleRuns = copyStyleRuns(source.styleRuns)
        break
      case 'boundVariables':
        copied.variableBindingScales = { ...source.variableBindingScales }
        copied.boundVariables = { ...source.boundVariables }
        break
      default:
        Reflect.set(copied, field, structuredClone(source[field]))
    }
  }
  return copied
}

/** The bindings of a copy: its own where it keeps them, and else those of the layer it copies. */
function syncedBindings(
  copy: SceneNode,
  source: SceneNode,
  kept: KeptFields
): Partial<Pick<SceneNode, 'boundVariables' | 'variableBindingScales'>> {
  if (kept.hasAllBindings) return {}
  const merge = <T>(own: Record<string, T>, followed: Record<string, T>): Record<string, T> => ({
    ...(pickBy(followed, (_, field) => !kept.hasBinding(field)) as Record<string, T>),
    ...(pickBy(own, (_, field) => kept.hasBinding(field)) as Record<string, T>)
  })
  return {
    boundVariables: merge(copy.boundVariables, source.boundVariables),
    variableBindingScales: merge(copy.variableBindingScales, source.variableBindingScales)
  }
}

/** What changes in a copy for it to follow the layer it copies in `fields`, and its bindings. */
export function followedFields(
  copy: SceneNode,
  source: SceneNode,
  fields: readonly (keyof SceneNode)[],
  kept: KeptFields,
  isSetElsewhere: (field: string) => boolean = () => false
): Partial<SceneNode> {
  const isKept = (field: string) => isSetElsewhere(field) || kept.has(copy, field)
  const followed = fields.filter((field) => {
    if (field === 'boundVariables' || isKept(field)) return false
    const owner = INSTANCE_SYNC_FIELD_OWNERS[field]
    return !(owner && isKept(owner)) && !isEqual(copy[field], source[field])
  })
  return { ...copiedFields(source, followed), ...syncedBindings(copy, source, kept) }
}

/** Updates a layer, unless that changes nothing. */
export function updateChanged(
  graph: SceneGraph,
  node: SceneNode,
  updates: Partial<SceneNode>
): void {
  const changes = pickBy(updates, (value, field) => !isEqual(value, node[field]))
  if (Object.keys(changes).length > 0) graph.updateNode(node.id, changes)
}
