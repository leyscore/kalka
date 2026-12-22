import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'

import { parentIdOf, type GuidLookup } from '../instance-overrides/source-index'
import type { ComponentPropDef } from '../instance-overrides/types'

/** A variant's property, which says only how it differs from that of its set. */
type InheritingDef = ComponentPropDef & { parentPropDefId?: GUID }

function definitionsNamed(record: NodeChange, name: string): ComponentPropDef[] {
  const definitions = (record.componentPropDefs ?? []) as ComponentPropDef[]
  return definitions.filter(({ id }) => id && guidToString(id) === name)
}

/**
 * Completes a record's properties with those they inherit from. `ancestors` go from the nearest
 * to the furthest, and are complete themselves.
 */
export function inheritFromAncestors(record: NodeChange, ancestors: readonly NodeChange[]): void {
  const definitions = record.componentPropDefs as InheritingDef[] | undefined
  if (!definitions) return
  record.componentPropDefs = definitions.map((definition) => {
    if (!definition.parentPropDefId) return definition
    const name = guidToString(definition.parentPropDefId)
    const holder = ancestors.find((ancestor) => definitionsNamed(ancestor, name).length > 0)
    if (!holder) throw new Error(`Missing parent property ${name}`)
    const found = definitionsNamed(holder, name)
    if (found.length > 1) throw new Error(`Ambiguous parent property ${name}`)
    return { ...structuredClone(found[0]), ...definition }
  })
}

type Sources = Pick<GuidLookup<NodeChange>, 'get'>

/** A record and all it is in, from the inside out. */
function lineage(record: NodeChange, sources: Sources): NodeChange[] {
  const line = new Set<NodeChange>()
  let current: NodeChange | undefined = record
  while (current) {
    if (line.has(current)) throw new Error('Cyclic component-property ancestry')
    line.add(current)
    current = sources.get(parentIdOf(current) ?? '')
  }
  return [...line]
}

/** Completes the properties of all records, each from those around it. */
export function inheritComponentPropertyDefinitions(
  records: readonly NodeChange[],
  sources: Sources
): void {
  const complete = new Set<NodeChange>()
  for (const record of records) {
    const line = lineage(record, sources)
    // The outermost comes first, as those in it take from it.
    for (let at = line.length - 1; at >= 0; at--) {
      if (complete.has(line[at])) continue
      inheritFromAncestors(line[at], line.slice(at + 1))
      complete.add(line[at])
    }
  }
}
