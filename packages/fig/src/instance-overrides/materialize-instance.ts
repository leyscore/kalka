import { gridCell } from '#fig/node-change/grid'
import { numericVariableBindingScales } from '#fig/node-change/variable/bindings'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { createDefaultSourceMetadata } from '@kalka/scene-graph/node-defaults'

import { type ConvertedRecord, convertNodeChange } from '../node-change'
import { occurrenceAssignmentScales, occurrenceScale } from './bindings/variables'
import type { InstanceOccurrence } from './occurrence/types'
import { recordNestedLayer, recordPropertyClaims } from './recorded-overrides'
import { shareUnchanged } from './shared-values'
import { symbolDataOf } from './types'

export interface MaterializedInstance {
  root: SceneNode
  /** The layer built for each occurrence. Those of one record have a layer each. */
  nodes: ReadonlyMap<InstanceOccurrence, SceneNode>
}

export interface MaterializeInstanceOptions {
  /** What records refer to by index, such as outlines. */
  blobs?: Uint8Array[]
  /** The id of the component's layer that each occurrence shows. */
  sourceChildren?: ReadonlyMap<InstanceOccurrence, string>
  /** Layers there already, which are updated instead of created. */
  existingNodes?: ReadonlyMap<InstanceOccurrence, SceneNode>
  /** The id for a layer with a record of its own, so that it has the same one at each load. */
  recordId?: (occurrence: InstanceOccurrence) => string | undefined
}

/** A layer to build, once all that it needs was found. */
interface LayerPlan {
  occurrence: InstanceOccurrence
  type: SceneNode['type']
  fields: Partial<SceneNode>
  source: SceneNode | undefined
  existing: SceneNode | undefined
  children: LayerPlan[]
}

/** Where a layer goes: the id of its parent, when that is there already, and its record. */
interface PlannedParent {
  id: string | undefined
  record?: InstanceOccurrence['properties']
  layoutMode?: SceneNode['layoutMode']
}

function layerType({ nodeType }: ConvertedRecord): SceneNode['type'] {
  if (nodeType !== 'DOCUMENT' && nodeType !== 'VARIABLE') return nodeType
  throw new Error(`Cannot materialize ${nodeType} as an instance descendant`)
}

/** What an occurrence keeps of its record. The rest is in the record it shows. */
function sourceMetadata(
  { properties }: InstanceOccurrence,
  converted: Partial<SceneNode>
): SceneNode['source'] {
  const metadata = createDefaultSourceMetadata()
  // Written back as it was, so that layers stay in the order Figma has them in.
  metadata.orderKey = properties.parentIndex?.position ?? null
  metadata.fig.layout = converted.source?.fig.layout ?? null
  metadata.fig.uniformScaleFactor = symbolDataOf(properties)?.uniformScaleFactor ?? null
  return metadata
}

/** Works out every layer before the first is written, so an error leaves the graph as it was. */
class InstancePlanner {
  private readonly planned = new Set<InstanceOccurrence>()

  constructor(
    private readonly graph: SceneGraph,
    private readonly components: ReadonlyMap<string, string>,
    private readonly options: MaterializeInstanceOptions
  ) {}

  plan(occurrence: InstanceOccurrence, parent: PlannedParent): LayerPlan {
    if (this.planned.has(occurrence)) throw new Error('Repeated or cyclic instance occurrence')
    const isRoot = this.planned.size === 0
    this.planned.add(occurrence)

    const { properties, sourceId } = occurrence
    const converted = convertNodeChange(properties, this.options.blobs ?? [], 'occurrence')
    const type = layerType(converted)
    const source = this.sourceOf(occurrence, type)
    const existing = this.options.existingNodes?.get(occurrence)
    if (existing && (this.graph.getNode(existing.id) !== existing || existing.type !== type))
      throw new Error(`Another layer has taken the place of ${sourceId}`)
    if (existing && existing.parentId !== parent.id)
      throw new Error(`The layer of ${sourceId} is in another parent`)

    const fields = this.complete(occurrence, converted.props, type, parent, source)
    // A component inside another was built on its own, with its layers.
    const isBuilt = existing?.type === 'COMPONENT' && !isRoot
    const own = { id: existing?.id, record: properties, layoutMode: fields.layoutMode }
    const children = isBuilt ? [] : occurrence.children.map((child) => this.plan(child, own))
    return { occurrence, type, fields, source, existing, children }
  }

  private sourceOf(occurrence: InstanceOccurrence, type: SceneNode['type']): SceneNode | undefined {
    const id = this.options.sourceChildren?.get(occurrence)
    if (!id) return undefined
    const source = this.graph.getNode(id)
    if (source?.type === type) return source
    throw new Error(`${occurrence.sourceId} shows a layer of another type, or none`)
  }

  private componentOf(id: string): string {
    const componentId = this.components.get(id)
    if (componentId && this.graph.getNode(componentId)?.type === 'COMPONENT') return componentId
    throw new Error(`Missing materialized component ${id}`)
  }

  /** Adds to the fields of a record those that depend on where it shows. */
  private complete(
    occurrence: InstanceOccurrence,
    fields: Partial<SceneNode>,
    type: SceneNode['type'],
    parent: PlannedParent,
    source: SceneNode | undefined
  ): Partial<SceneNode> {
    const { derivedSize, layoutScale, mainComponentId, properties, variableBindingScales } =
      occurrence
    if (type === 'TEXT' && derivedSize)
      fields.derivedLayout = { width: derivedSize.x, height: derivedSize.y }
    if (parent.record && parent.layoutMode === 'GRID') {
      const cell = gridCell(parent.record, properties)
      if (cell) fields.gridPosition = cell
    }
    // The conversion made these fields for this layer only, so they need no copy.
    return Object.assign(fields, {
      variableAssignmentScales: occurrenceAssignmentScales(occurrence),
      componentScale: occurrenceScale(occurrence),
      variableBindingScales: numericVariableBindingScales(
        fields.boundVariables ?? {},
        layoutScale ?? 1,
        variableBindingScales
      ),
      componentId:
        mainComponentId === null ? (source?.id ?? null) : this.componentOf(mainComponentId),
      source: sourceMetadata(occurrence, fields)
    } satisfies Partial<SceneNode>)
  }
}

/**
 * Builds the layers of an instance, a component or a page as they were read. It neither syncs
 * nor lays them out. `components` has the id of each component by its GUID; those the layers
 * show have to be there.
 */
export function materializeInstance(
  graph: SceneGraph,
  parentId: string,
  occurrence: InstanceOccurrence,
  components: ReadonlyMap<string, string>,
  options: MaterializeInstanceOptions = {}
): MaterializedInstance {
  if (!graph.getNode(parentId)) throw new Error('Missing materialization parent')
  const nodes = new Map(options.existingNodes)

  /** Creates or updates the layer. One in no instance is a record of its own. */
  const write = (plan: LayerPlan, parent: string, isInInstance: boolean): SceneNode => {
    const { existing, fields, type } = plan
    if (existing) {
      graph.updateNode(existing.id, fields)
      return existing
    }
    const id = isInInstance ? undefined : options.recordId?.(plan.occurrence)
    if (id) return graph.createNodeWithId(id, type, parent, fields)
    return graph.createNode(type, parent, fields)
  }
  const build = (plan: LayerPlan, parent: string, instance?: SceneNode): SceneNode => {
    const { children, existing, occurrence: built, source } = plan
    const layer = write(plan, parent, instance !== undefined)
    nodes.set(built, layer)
    if (source) shareUnchanged(graph, layer, source)
    if (existing?.type === 'COMPONENT' && built !== occurrence) return layer
    if (instance) recordNestedLayer(instance, layer, built, source)
    const around = layer.type === 'INSTANCE' ? layer : instance
    const childIds = children.map((child) => build(child, layer.id, around).id)
    graph.setNodeFieldsRaw(layer.id, { childIds })
    return layer
  }

  const planner = new InstancePlanner(graph, components, options)
  const root = build(planner.plan(occurrence, { id: parentId }), parentId)
  recordPropertyClaims(graph, nodes)
  return { root, nodes }
}
