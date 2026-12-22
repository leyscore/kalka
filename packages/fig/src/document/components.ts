import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { occurrences } from '../instance-overrides/occurrence/path'
import type { InstanceOccurrence } from '../instance-overrides/occurrence/types'
import { parentIdOf, type GuidLookup } from '../instance-overrides/source-index'

/** A component to build, once those its own layers show are. */
export interface ComponentConstruction {
  sourceId: string
  occurrence: InstanceOccurrence
  parentSourceId: string
  pageSourceId: string
}

type Sources = Pick<GuidLookup<NodeChange>, 'get'>

function pageOf(sources: Sources, component: string): string {
  const passed = new Set<string>()
  let id: string | undefined = component
  while (id) {
    if (passed.has(id)) throw new Error(`Cyclic source hierarchy at ${id}`)
    passed.add(id)
    const record = sources.get(id)
    if (!record) throw new Error(`Missing source ancestor ${id}`)
    if (record.type === 'CANVAS') return id
    id = parentIdOf(record)
  }
  throw new Error(`Component ${component} has no source page`)
}

/** The components drawn on pages, outside of what instances show. */
function* drawnComponents(layer: InstanceOccurrence): Generator<InstanceOccurrence> {
  if (layer.mainComponentId !== null) return
  if (layer.properties.type === 'SYMBOL') yield layer
  for (const child of layer.children) yield* drawnComponents(child)
}

/**
 * The components some pages need, in an order to build them in.
 *
 * A page read only for a layer in a component has that component without its other layers.
 * `isWhole` tells it from one to build; it is built when all of it is read.
 */
export function planComponentConstruction(
  pages: readonly InstanceOccurrence[],
  readComponent: (id: string) => InstanceOccurrence,
  sources: Sources,
  isWhole: (id: string) => boolean = () => true
): ComponentConstruction[] {
  const drawn = new Map(
    pages.flatMap((page) => [...drawnComponents(page)].map((layer) => [layer.sourceId, layer]))
  )
  /** Components in the order they are done; one still without its plan is being looked into. */
  const started = new Set<string>()
  const plans = new Map<string, ComponentConstruction>()

  const planFor = (layer: InstanceOccurrence): void => {
    for (const { sourceId, mainComponentId, properties } of occurrences(layer)) {
      if (mainComponentId !== null) plan(mainComponentId)
      if (properties.type === 'SYMBOL' && isWhole(sourceId)) plan(sourceId)
    }
  }
  const plan = (sourceId: string): void => {
    if (plans.has(sourceId)) return
    if (started.has(sourceId)) throw new Error(`Cyclic component dependency ${sourceId}`)
    started.add(sourceId)
    const record = sources.get(sourceId)
    const parentSourceId = record && parentIdOf(record)
    if (!parentSourceId) throw new Error(`Missing component parent ${sourceId}`)
    const pageSourceId = pageOf(sources, sourceId)
    const occurrence = drawn.get(sourceId) ?? readComponent(sourceId)
    occurrence.children.forEach(planFor)
    plans.set(sourceId, { sourceId, occurrence, parentSourceId, pageSourceId })
  }
  pages.forEach(planFor)
  return [...plans.values()]
}
