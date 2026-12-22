import { isEqual, pick, sortBy } from 'es-toolkit'

import {
  cloneInstanceOverrideState,
  createInstanceOverrideState,
  getInstanceOverride,
  INSTANCE_OVERRIDE_FIELDS,
  ownsSlotContent,
  recordInstanceOverride,
  setInstanceOverride,
  slotPropertyId,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'

type Node = Readonly<SceneNode>
/** The layers of an instance by the component layer each one shows. */
type LayersBySource = Map<string, Node>

/** What sets a component made from an instance apart from it. */
const COMPONENT_FIELDS = {
  type: 'COMPONENT',
  componentId: null,
  componentPropertyAssignments: {},
  x: 0,
  y: 0,
  rotation: 0,
  visible: true,
  locked: false
} satisfies Partial<SceneNode>

type OverrideField = (typeof INSTANCE_OVERRIDE_FIELDS)[number]

const INTERNAL_PAGE = 'Internal Only Canvas'

function isOrphan(graph: SceneGraph, node: Node): boolean {
  return !!node.componentId && node.childIds.length > 0 && !graph.nodes.has(node.componentId)
}

/** Whether an instance still shows a component that is no longer in the document. */
export function hasDeletedComponents(graph: SceneGraph): boolean {
  for (const [componentId, instances] of graph.instanceIndex) {
    if (graph.nodes.has(componentId)) continue
    for (const id of instances) {
      const node = graph.getNode(id)
      if (node?.type === 'INSTANCE' && isOrphan(graph, node)) return true
    }
  }
  return false
}

/** The component layer a layer of `instance` shows, which a swapped layer keeps apart. */
function sourceIdOf(instance: Node, layer: Node): string | null {
  const swapped = getInstanceOverride(
    instance.instanceOverrides,
    instance.id,
    layer.id,
    'sourceComponentId'
  )
  return typeof swapped === 'string' ? swapped : layer.componentId
}

function layersBySource(graph: SceneGraph, instance: Node): LayersBySource {
  const layers: LayersBySource = new Map()
  const visit = (parent: Node) => {
    for (const child of graph.getChildren(parent.id)) {
      const source = sourceIdOf(instance, child)
      if (!source) continue
      layers.set(source, child)
      if (child.type !== 'INSTANCE' && !ownsSlotContent(graph, child)) visit(child)
    }
  }
  visit(instance)
  return layers
}

/** How much an instance changed, those inside it included: fields, and properties such as slots. */
function overrideCount(graph: SceneGraph, instance: Node): number {
  const { instanceOverrides, componentPropertyAssignments, childIds } = instance
  let count = instanceOverrides.self.size + Object.keys(componentPropertyAssignments).length
  for (const fields of instanceOverrides.descendants.values()) count += fields.size
  for (const id of childIds) {
    const child = graph.getNode(id)
    if (child) count += overrideCount(graph, child)
  }
  return count
}

/** The fields an instance may change in which two layers differ. */
function differences(a: Node, b: Node, ignored: readonly string[]): OverrideField[] {
  return INSTANCE_OVERRIDE_FIELDS.filter(
    (field) => !ignored.includes(field) && !isEqual(a[field], b[field])
  )
}

/** A layer's own fields, for a layer made from it elsewhere. */
function ownFields(node: Node): Partial<SceneNode> {
  const { id: _id, parentId: _parent, childIds: _children, ...fields } = node
  return { ...structuredClone(fields), instanceOverrides: createInstanceOverrideState() }
}

/**
 * The instances of deleted components, by component; those inside another one come later. The
 * components others hold, or hold an instance of, come last, since those make them again.
 */
function orphansByComponent(graph: SceneGraph): Map<string, Node[]> {
  const nodes = [...graph.getAllNodes()]
  const orphans = nodes.filter((node) => node.type === 'INSTANCE' && isOrphan(graph, node))
  const ids = new Set(orphans.map(({ id }) => id))
  const isInside = (node: Node) => {
    let parent = node.parentId ? graph.getNode(node.parentId) : undefined
    while (parent) {
      if (ids.has(parent.id)) return true
      parent = parent.parentId ? graph.getNode(parent.parentId) : undefined
    }
    return false
  }
  const groups = new Map<string, Node[]>()
  for (const node of orphans) {
    if (!node.componentId || isInside(node)) continue
    const group = groups.get(node.componentId)
    if (group) group.push(node)
    else groups.set(node.componentId, [node])
  }
  const inside = nodes.filter(({ type }) => type === 'INSTANCE' || type === 'COMPONENT')
  const held = new Set(inside.filter(isInside).map(({ componentId }) => componentId))
  return new Map(sortBy([...groups], [([componentId]) => held.has(componentId)]))
}

/** Gives a component made again the slot property a layer of it holds the content of. */
function defineSlot(graph: SceneGraph, component: Node, layer: Node): void {
  const id = slotPropertyId(layer)
  const definitions = component.componentPropertyDefinitions
  if (!id || definitions.some((definition) => definition.id === id)) return
  const slot = { id, name: layer.name, type: 'SLOT', defaultValue: '' } as const
  graph.updateNode(component.id, {
    componentPropertyDefinitions: [...definitions, { ...slot, preferredValues: [] }]
  })
}

/**
 * Makes a deleted component again from its instances, under the IDs it had, so each instance
 * still finds the layer it shows. The instance with the fewest changes gives the layers; a field
 * it changed is read from an instance that did not.
 */
function rebuildComponent(
  graph: SceneGraph,
  pageId: string,
  componentId: string,
  instances: readonly Node[]
): void {
  const model = instances.reduce((least, node) =>
    overrideCount(graph, node) < overrideCount(graph, least) ? node : least
  )
  const others = instances
    .filter((node) => node !== model)
    .map((instance) => ({ instance, layers: layersBySource(graph, instance) }))

  const unchanged = (source: string, layer: Node): Partial<SceneNode> => {
    const isSelf = layer.id === model.id
    const { self, descendants } = model.instanceOverrides
    const fields: Partial<SceneNode> = {}
    for (const field of (isSelf ? self : descendants.get(layer.id))?.keys() ?? []) {
      if (field === 'sourceComponentId' || !Reflect.has(layer, field)) continue
      for (const { instance, layers } of others) {
        const same = isSelf ? instance : layers.get(source)
        const state = instance.instanceOverrides
        if (!same || getInstanceOverride(state, instance.id, same.id, field) !== undefined) continue
        Reflect.set(fields, field, structuredClone(Reflect.get(same, field)))
        break
      }
    }
    return fields
  }

  const component = graph.createNode('COMPONENT', pageId, {
    ...ownFields(model),
    ...unchanged(componentId, model),
    ...COMPONENT_FIELDS,
    id: componentId
  })
  const moved = new Map<string, string>()

  /**
   * `shown` is the component layer the copies of a nested instance's layers link to; `from` is
   * the instance the layers are in.
   */
  const addLayers = (parent: Node, targetId: string, shown?: Node, from = model) => {
    for (const child of graph.getChildren(parent.id)) {
      const source = sourceIdOf(from, child)
      if (!source) continue
      const shownId = shown?.childIds.at(parent.childIds.indexOf(child.id))
      const main = child.componentId === source ? mainOfMoved(source) : mainOf(child)
      const nested = child.type === 'INSTANCE' && !shown ? (main ?? copyAsComponent(child)) : null
      const layer = graph.createNode(child.type, targetId, {
        ...ownFields(child),
        ...unchanged(source, child),
        // A layer moved out of the component before the deletion keeps its ID where it is now.
        ...(graph.nodes.has(source) ? {} : { id: source }),
        componentId: nested?.id ?? shownId ?? null
      })
      if (layer.id !== source) moved.set(source, layer.id)
      if (!shown) defineSlot(graph, component, layer)
      if (ownsSlotContent(graph, child)) addSlotLayers(source, layer.id)
      else if (nested && nested === main) followMain(child, layer, main)
      else addLayers(child, layer.id, nested ?? graph.getNode(shownId ?? ''), from)
    }
  }

  /** The layers a slot had in the component, which an instance that did not fill it shows. */
  const addSlotLayers = (source: string, targetId: string) => {
    for (const { instance, layers } of others) {
      const slot = layers.get(source)
      if (slot && !ownsSlotContent(graph, slot)) {
        addLayers(slot, targetId, undefined, instance)
        return
      }
    }
  }

  /** Which component a nested instance was of went with the deleted one, so it gets its own. */
  const copyAsComponent = (instance: Node) => {
    const copy = graph.cloneTree(instance.id, pageId, COMPONENT_FIELDS)
    if (copy) {
      unlink(graph, copy)
      for (const nested of nestedInstances(graph, copy)) {
        const main = nested.componentId ? graph.getNode(nested.componentId) : undefined
        if (main) followChain(graph, nested)
        else {
          const made = copyAsComponent(nested)
          if (made) showCopy(graph, nested, made)
        }
      }
    }
    return copy
  }

  /** The component of a nested instance that was moved out of the deleted one, and still shows it. */
  const mainOfMoved = (source: string): Node | undefined => {
    let node = graph.getNode(source)
    while (node?.type === 'INSTANCE') node = graph.getNode(node.componentId ?? '')
    return node?.type === 'COMPONENT' ? node : undefined
  }

  /** The component of a nested instance, made again first when it was deleted too. */
  const mainOf = ({ componentId: id }: Node): Node | undefined => {
    if (!id) return undefined
    if (!graph.nodes.has(id)) {
      const shows = (node: Node) => node.componentId === id && node.childIds.length > 0
      const same = [...graph.getAllNodes()].filter(({ type }) => type === 'INSTANCE').filter(shows)
      if (same.length > 0) rebuildComponent(graph, pageId, id, same)
    }
    return graph.getNode(id)
  }

  /** Fills a nested instance from its component, keeping what `shown` has different. */
  const followMain = (shown: Node, instance: Node, main: Node) => {
    graph.populateInstanceChildren(instance.id, main.id)
    const compare = (from: Node, to: Node) => {
      for (const [index, id] of to.childIds.entries()) {
        const layer = graph.getNode(id)
        const look = graph.getNode(from.childIds.at(index) ?? '')
        if (!layer || !look) continue
        const fields = differences(look, layer, ['boundVariables'])
        if (fields.length > 0) {
          graph.updateNode(id, structuredClone(pick(look, fields)))
          recordInstanceOverride(graph, id, fields)
        }
        compare(look, layer)
      }
    }
    compare(shown, instance)
  }

  addLayers(model, component.id)
  for (const instance of instances) {
    if (moved.size > 0) relink(graph, instance, moved)
    keepLook(graph, instance)
  }
}

/**
 * Records what an instance shows differently from the component made again, which took a change
 * for its own where every instance had one. Sizes follow from the layout.
 */
function keepLook(graph: SceneGraph, instance: Node): void {
  const compare = (layer: Node, shown: Node) => {
    const fields = differences(layer, shown, ['boundVariables', 'width', 'height'])
    if (fields.length > 0) recordInstanceOverride(graph, layer.id, fields)
  }
  const compareInside = (parent: Node, shownParent: Node) => {
    if (parent.childIds.length !== shownParent.childIds.length) return
    for (const [index, id] of parent.childIds.entries()) {
      const layer = graph.getNode(id)
      const shown = graph.getNode(shownParent.childIds[index] ?? '')
      if (!layer || shown?.type !== layer.type) continue
      compare(layer, shown)
      compareInside(layer, shown)
    }
  }
  for (const [source, layer] of layersBySource(graph, instance)) {
    const shown = graph.getNode(source)
    if (!shown) continue
    compare(layer, shown)
    // A swapped layer shows another component, which has layers of its own.
    const isSwapped = layer.componentId !== source && layer.componentId !== shown.componentId
    if (layer.type === 'INSTANCE' && !isSwapped) compareInside(layer, shown)
  }
}

/** The instances in a component, without those inside other instances. */
function nestedInstances(graph: SceneGraph, component: Node): Node[] {
  return graph
    .getChildren(component.id)
    .flatMap((child) => (child.type === 'INSTANCE' ? [child] : nestedInstances(graph, child)))
}

/** Links an instance and its layers to a component copied from it. */
function showCopy(graph: SceneGraph, layer: Node, copied: Node): void {
  graph.updateNode(layer.id, {
    componentId: copied.id,
    instanceOverrides: createInstanceOverrideState()
  })
  for (const [index, id] of layer.childIds.entries()) {
    const child = graph.getNode(id)
    const copy = graph.getNode(copied.childIds.at(index) ?? '')
    if (child && copy) showCopy(graph, child, copy)
  }
}

/**
 * Links an instance that stands alone to a component. One that came out of a deleted component,
 * where it was detached, still shows the instance in there.
 */
function followChain(graph: SceneGraph, instance: Node): void {
  const visit = (layer: Node) => {
    const source = layer.componentId ? graph.getNode(layer.componentId) : undefined
    if (source?.componentId) graph.updateNode(layer.id, { componentId: source.componentId })
    for (const child of graph.getChildren(layer.id)) visit(child)
  }
  const seen = new Set<string>()
  let main = graph.getNode(instance.componentId ?? '')
  while (main?.type === 'INSTANCE' && !seen.has(main.id)) {
    seen.add(main.id)
    visit(instance)
    main = graph.getNode(instance.componentId ?? '')
  }
}

/** Makes the layers copied from an instance a component's own. */
function unlink(graph: SceneGraph, component: Node): void {
  const visit = (node: Node) => {
    const instanceOverrides = createInstanceOverrideState()
    graph.updateNode(node.id, { componentId: null, instanceOverrides })
    if (node.id !== component.id) defineSlot(graph, component, node)
    for (const child of graph.getChildren(node.id)) if (child.type !== 'INSTANCE') visit(child)
  }
  visit(component)
}

/** Points the layers of an instance at the component layers that got another ID. */
function relink(graph: SceneGraph, instance: Node, moved: ReadonlyMap<string, string>): void {
  const instanceOverrides = cloneInstanceOverrideState(instance.instanceOverrides)
  for (const [source, layer] of layersBySource(graph, instance)) {
    const target = moved.get(source)
    if (!target) continue
    if (layer.componentId === source) graph.updateNode(layer.id, { componentId: target })
    else setInstanceOverride(instanceOverrides, instance.id, layer.id, 'sourceComponentId', target)
  }
  graph.updateNode(instance.id, { instanceOverrides })
}

/**
 * The document to write when an instance shows a component that was deleted: a copy that holds
 * the component again on the page Figma never shows, as Figma keeps a deleted one. A `.fig`
 * instance has no layers of its own, so without its component it opened empty, or stopped the
 * file from being written at all.
 */
export function withDeletedComponents(graph: SceneGraph): SceneGraph {
  if (!hasDeletedComponents(graph)) return graph
  const copy = cloneSceneGraphForFigExport(graph)
  let page = copy.getPages(true).find(({ internalOnly }) => internalOnly)
  if (!page) {
    page = copy.addPage(INTERNAL_PAGE)
    copy.updateNode(page.id, { internalOnly: true })
  }
  // A component made again may hold instances of another deleted one, which the next round makes.
  for (let groups = orphansByComponent(copy); groups.size > 0; groups = orphansByComponent(copy))
    for (const [componentId, instances] of groups)
      if (!copy.nodes.has(componentId)) rebuildComponent(copy, page.id, componentId, instances)
      else for (const instance of instances) followChain(copy, instance)
  return copy
}
