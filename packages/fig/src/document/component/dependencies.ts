import {
  assignedSlotContent,
  propertyAssignmentsOf,
  recordWithOverrides,
  symbolDataOf,
  type ComponentPropAssignment,
  type SymbolOverride
} from '#fig/instance-overrides/types'
import { compact } from 'es-toolkit/array'

import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'

type Resolve = (reference: NodeChange['variableSetID']) => string | undefined

/** What a property says of the components it offers. */
interface OfferingDefinition extends Pick<ComponentPropAssignment, 'varValue'> {
  type?: string
  initialValue?: ComponentPropAssignment['value']
  preferredValues?: { instanceSwapValues?: Array<{ key?: string; version?: string }> }
}

function componentOf({ value, varValue }: ComponentPropAssignment): (GUID | undefined)[] {
  return [value?.guidValue, varValue?.value?.symbolIdValue?.guid]
}

/**
 * The components a layer names: shown, swapped in, or on offer as the value of a property, which
 * someone may choose later. One on offer from a library may not be in the file, and is told by
 * its key.
 */
export function componentDependencies(
  layer: NodeChange,
  resolve?: Resolve,
  onExternal?: (key: string) => void
): ReadonlySet<string> {
  const components = new Set<string>()
  const add = (guids: readonly (GUID | undefined)[]): void => {
    for (const guid of compact(guids)) components.add(guidToString(guid))
  }
  const addPreferred = ({ preferredValues }: OfferingDefinition): void => {
    for (const { key, version } of preferredValues?.instanceSwapValues ?? []) {
      if (!key) continue
      const id = resolve?.({ assetRef: { key, version } })
      if (id) components.add(id)
      else if (onExternal) onExternal(key)
      else throw new Error(`Unresolved preferred component ${key}`)
    }
  }
  for (const part of recordWithOverrides(layer)) {
    add([symbolDataOf(part)?.symbolID, (part as SymbolOverride).overriddenSymbolID])
    for (const definition of (part.componentPropDefs ?? []) as OfferingDefinition[]) {
      const { type, initialValue: value, varValue } = definition
      if (type === 'INSTANCE_SWAP') add(componentOf({ value, varValue }))
      if (type === 'INSTANCE_SWAP' || type === 'SLOT') addPreferred(definition)
    }
    for (const assignment of propertyAssignmentsOf(part)) add(componentOf(assignment))
  }
  return components
}

/** The frames a layer fills slots with, which Figma keeps on a page of their own. */
export function slotContentDependencies(layer: NodeChange): ReadonlySet<string> {
  const frames = [...recordWithOverrides(layer)]
    .flatMap(propertyAssignmentsOf)
    .map(({ varValue }) => assignedSlotContent(varValue?.value))
  return new Set(compact(frames).map(guidToString))
}
