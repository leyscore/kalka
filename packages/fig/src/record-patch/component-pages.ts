import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { symbolDataOf, symbolOverridesOf } from '../instance-overrides/types'
import { idOfGuid } from './merge'

/** The components an instance shows: its own, and those its overrides put in nested instances. */
function shownComponents(instance: NodeChange): string[] {
  const guids = [
    symbolDataOf(instance)?.symbolID,
    ...symbolOverridesOf(instance).map((override) => override.overriddenSymbolID)
  ]
  return guids.flatMap((guid) => idOfGuid(guid) ?? [])
}

/** The page a layer is on and the component definition it is in, nearest first. */
function surroundings(byId: ReadonlyMap<string, NodeChange>, layerId: string) {
  const passed = new Set<string>()
  let page: string | undefined
  let component: string | undefined
  let id: string | undefined = layerId
  while (id !== undefined && !passed.has(id)) {
    passed.add(id)
    const record = byId.get(id)
    if (record?.type === 'CANVAS') page ??= id
    if (record?.type === 'SYMBOL') component ??= id
    id = idOfGuid(record?.parentIndex?.guid)
  }
  return { page, component }
}

/**
 * The pages to save again after an edit to these components: those with an instance of one, or of a
 * component made with one, since instances are saved with sizes worked out from it.
 */
export function figComponentUsePages(
  records: readonly NodeChange[],
  componentIds: readonly string[]
): string[] {
  const byId = new Map<string, NodeChange>()
  const instancesOf = new Map<string, string[]>()
  for (const record of records) {
    const id = idOfGuid(record.guid)
    if (!id) continue
    byId.set(id, record)
    if (record.type !== 'INSTANCE') continue
    for (const component of shownComponents(record)) {
      const instances = instancesOf.get(component)
      if (instances) instances.push(id)
      else instancesOf.set(component, [id])
    }
  }

  const pages = new Set<string>()
  // A set visits what is added to it on the way: the components found to nest one of these.
  const affected = new Set(componentIds)
  for (const affectedId of affected)
    for (const instance of instancesOf.get(affectedId) ?? []) {
      const { page, component } = surroundings(byId, instance)
      if (page) pages.add(page)
      if (component) affected.add(component)
    }
  return [...pages]
}
