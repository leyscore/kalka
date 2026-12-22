import { isEqual } from 'es-toolkit/predicate'

import type { NodeChange, Paint } from '@kalka/kiwi/fig/codec'
import { setInstanceOverride, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { createDefaultSourceMetadata } from '@kalka/scene-graph/node-defaults'

import { type ConvertedRecord, convertNodeChange } from '../node-change'
import { gridCell } from '../node-change/grid'
import { numericVariableBindingScales } from '../node-change/variable/bindings'
import {
  recordVariableBindingClaims,
  occurrenceAssignmentScales,
  occurrenceScale
} from './bindings/variables'
import { OVERRIDE_FIELDS, type OverrideField, type RawOverrideField } from './fields'
import { resolveOccurrencePath } from './interpret'
import type { InstanceOccurrence } from './occurrence/types'
import { symbolDataOf } from './types'

function occurrenceMetadata(current: InstanceOccurrence, converted: ConvertedRecord) {
  const metadata = createDefaultSourceMetadata()
  // Figma's own sibling key, so re-export keeps the order Figma saved.
  metadata.orderKey = current.properties.parentIndex?.position ?? null
  metadata.fig.layout = converted.props.source?.fig.layout ?? null
  metadata.fig.uniformScaleFactor = symbolDataOf(current.properties)?.uniformScaleFactor ?? null
  return metadata
}

/**
 * Fields a layer keeps its own: its children, and state written in place, such as its source
 * metadata and its override maps.
 */
const OWN_FIELDS = new Set(['childIds', 'source', 'instanceOverrides'])

const isPlain = (value: object): boolean => {
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * Whether two values are equal and may be one object. Maps and sets are written in place, so
 * values holding them never are. One walk answers both, as every field of every layer asks.
 */
function mayBeShared(value: unknown, original: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return value === original || (Number.isNaN(value) && Number.isNaN(original))
  }
  if (value instanceof Map || value instanceof Set) return false
  if (value === original && ArrayBuffer.isView(value)) return true
  if (typeof original !== 'object' || original === null) return false
  if (Array.isArray(value)) {
    if (!Array.isArray(original) || value.length !== original.length) return false
    return value.every((item, index) => mayBeShared(item, original[index]))
  }
  if (!isPlain(value) || !isPlain(original)) return isEqual(value, original)
  const keys = Object.keys(value)
  if (keys.length !== Object.keys(original).length) return false
  return keys.every(
    (key) =>
      Object.hasOwn(original, key) &&
      mayBeShared(Reflect.get(value, key), Reflect.get(original, key))
  )
}

/**
 * A layer inside an instance holds what its component's layer holds unless an override changed
 * it. Each equal value is the component layer's own object rather than a copy, so a design kit's
 * many instances do not each repeat their components' paints, glyphs, and defaults. Values are
 * replaced, never written into, once loaded; loading writes only into fields a layer keeps.
 */
function shareUnchanged(
  graph: SceneGraph,
  node: Readonly<SceneNode>,
  source: Readonly<SceneNode>
): void {
  const shared: Partial<SceneNode> = {}
  for (const field of Object.keys(node)) {
    if (OWN_FIELDS.has(field)) continue
    const value: unknown = Reflect.get(node, field)
    const original: unknown = Reflect.get(source, field)
    if (value === original || value === null || typeof value !== 'object') continue
    if (!mayBeShared(value, original)) continue
    Reflect.set(shared, field, original)
  }
  graph.setNodeFieldsRaw(node.id, shared)
}

export interface MaterializedInstance {
  root: SceneNode
  /** Occurrence object identity distinguishes repeated uses of a source node. */
  nodes: ReadonlyMap<InstanceOccurrence, SceneNode>
}

/**
 * Materialize an interpreted tree. Population, sync and layout are the caller's to run.
 * Component IDs must refer to existing COMPONENT nodes in the destination graph.
 * Occurrence provenance stays in the returned map, not in fabricated FIG metadata.
 */
/** What an occurrence tree needs beyond the graph it is written into. */
export interface MaterializeInstanceOptions {
  blobs?: Uint8Array[]
  /** Graph ids for occurrences a component definition already materialized. */
  sourceChildren?: ReadonlyMap<InstanceOccurrence, string>
  /** Nodes to update in place rather than create, keyed by occurrence. */
  existingNodes?: ReadonlyMap<InstanceOccurrence, SceneNode>
  /**
   * The id to create a layer under that is a record of its own, not a copy inside an instance:
   * its saved GUID, so it keeps one id across loads. Undefined creates it under a fresh id.
   */
  recordId?: (occurrence: InstanceOccurrence) => string | undefined
}

/** A document or a variable is a resource record, never a node in an expansion. */
function assertMaterializableType(
  nodeType: 'DOCUMENT' | 'VARIABLE' | SceneNode['type']
): asserts nodeType is SceneNode['type'] {
  if (nodeType === 'DOCUMENT' || nodeType === 'VARIABLE') {
    throw new Error(`Cannot materialize ${nodeType} as an instance descendant`)
  }
}

export function materializeInstance(
  graph: SceneGraph,
  parentId: string,
  occurrence: InstanceOccurrence,
  components: ReadonlyMap<string, string>,
  options: MaterializeInstanceOptions = {}
): MaterializedInstance {
  const { blobs = [], sourceChildren = new Map(), existingNodes = new Map(), recordId } = options
  if (!graph.getNode(parentId)) throw new Error('Missing materialization parent')
  const prepared = new Map<InstanceOccurrence, ConvertedRecord>()
  const validate = (current: InstanceOccurrence): void => {
    if (prepared.has(current)) throw new Error('Repeated or cyclic instance occurrence')
    const converted = convertNodeChange(current.properties, blobs, 'occurrence')
    if (converted.nodeType === 'TEXT' && current.derivedSize) {
      converted.props.derivedLayout = {
        width: current.derivedSize.x,
        height: current.derivedSize.y
      }
    }
    assertMaterializableType(converted.nodeType)
    const existing = existingNodes.get(current)
    if (
      existing &&
      (graph.getNode(existing.id) !== existing || existing.type !== converted.nodeType)
    ) {
      throw new Error(`Invalid preallocated occurrence ${current.sourceId}`)
    }
    prepared.set(current, converted)
    const sourceChildId = sourceChildren.get(current)
    if (sourceChildId && graph.getNode(sourceChildId)?.type !== converted.nodeType) {
      throw new Error(`Invalid source child for ${current.sourceId}`)
    }
    if (current.mainComponentId !== null) {
      const id = components.get(current.mainComponentId)
      if (!id || graph.getNode(id)?.type !== 'COMPONENT') {
        throw new Error(`Missing materialized component ${current.mainComponentId}`)
      }
    }
    for (const child of current.children) {
      validate(child)
      if (converted.props.layoutMode !== 'GRID') continue
      const gridPosition = gridCell(current.properties, child.properties)
      if (gridPosition) Object.assign(prepared.get(child)?.props ?? {}, { gridPosition })
    }
  }
  validate(occurrence)
  const nodes = new Map<InstanceOccurrence, SceneNode>(existingNodes)
  const applyBindingClaims = (
    current: InstanceOccurrence,
    node: SceneNode,
    owner?: SceneNode
  ): void => {
    if (!owner) return
    for (const claim of current.bindingClaims) {
      if (claim.origin === 'assignment' && claim.field === 'visible') {
        setInstanceOverride(owner.instanceOverrides, owner.id, node.id, 'visible', node.visible)
      }
    }
  }
  /** A record of its own takes its saved GUID, and a copy inside an instance a fresh id. */
  const createLayer = (
    current: InstanceOccurrence,
    nodeType: SceneNode['type'],
    parent: string,
    props: Partial<SceneNode>,
    owner: SceneNode | undefined
  ): SceneNode => {
    const id = owner ? undefined : recordId?.(current)
    return id
      ? graph.createNodeWithId(id, nodeType, parent, props)
      : graph.createNode(nodeType, parent, props)
  }
  const create = (current: InstanceOccurrence, parent: string, owner?: SceneNode): SceneNode => {
    const converted = prepared.get(current)
    if (!converted) throw new Error('Missing prepared occurrence')
    const { nodeType, props } = converted
    assertMaterializableType(nodeType)
    const metadata = occurrenceMetadata(current, converted)
    // The converted fields are this layer's alone, so they are completed in place.
    Object.assign(props, {
      variableAssignmentScales: occurrenceAssignmentScales(current),
      componentScale: occurrenceScale(current),
      variableBindingScales: numericVariableBindingScales(
        props.boundVariables ?? {},
        current.layoutScale ?? 1,
        current.variableBindingScales
      ),
      componentId:
        current.mainComponentId === null
          ? (sourceChildren.get(current) ?? null)
          : components.get(current.mainComponentId),
      source: metadata
    } satisfies Partial<SceneNode>)
    const existing = existingNodes.get(current)
    if (existing && existing.parentId !== parent) {
      throw new Error(`Preallocated occurrence has wrong parent ${current.sourceId}`)
    }
    const node = existing ?? createLayer(current, nodeType, parent, props, owner)
    if (existing) graph.updateNode(existing.id, props)
    const sharedSource = graph.getNode(sourceChildren.get(current) ?? '')
    if (sharedSource) shareUnchanged(graph, node, sharedSource)
    nodes.set(current, node)
    if (existing && current !== occurrence && node.type === 'COMPONENT') return node
    applyBindingClaims(current, node, owner)
    const sourceChildId = sourceChildren.get(current)
    if (owner && current.mainComponentId !== null && sourceChildId) {
      setInstanceOverride(
        owner.instanceOverrides,
        owner.id,
        node.id,
        'sourceComponentId',
        sourceChildId
      )
      const sourceChild = graph.getNode(sourceChildId)
      if (sourceChild?.componentId !== node.componentId) {
        setInstanceOverride(
          owner.instanceOverrides,
          owner.id,
          node.id,
          'componentId',
          node.componentId
        )
      }
    }
    const children = current.children.map(
      (child) => create(child, node.id, node.type === 'INSTANCE' ? node : owner).id
    )
    graph.setNodeFieldsRaw(node.id, { childIds: children })
    return node
  }
  const root = create(occurrence, parentId)
  recordPropertyClaims(graph, nodes)
  return { root, nodes }
}

/** Whether a raw claim actually carries the scene value its kind maps to. */
function claimApplies(field: OverrideField, value: unknown, target: SceneNode): boolean {
  if (field.kind === 'text')
    return typeof value === 'object' && value !== null && 'characters' in value
  if (field.kind === 'text-style') return Boolean(target.textStyleId)
  return true
}

/**
 * A claimed paint carries its colour alias inside the paint, so the binding it declares is
 * part of the claim too; otherwise a later component sync restores the component's binding.
 */
function recordPaintBindingClaims(
  owner: SceneNode,
  target: SceneNode,
  scene: keyof SceneNode,
  paints: unknown
): void {
  if (!Array.isArray(paints)) return
  let declared = false
  for (const [index, paint] of paints.entries()) {
    const alias = (paint as Paint).colorVar?.value?.alias
    if (!alias) continue
    const field = `boundVariables/${scene}/${index}/color`
    setInstanceOverride(
      owner.instanceOverrides,
      owner.id,
      target.id,
      field,
      target.boundVariables[`${scene}/${index}/color`] ?? null
    )
    declared = true
  }
  if (declared) setInstanceOverride(owner.instanceOverrides, owner.id, target.id, 'boundVariables')
}

/**
 * Scene fields whose pixel value a claim on `raw` changes without naming them: a line height
 * Figma keeps relative to the font (the font's own height, or a multiple of its size) follows a
 * claimed font or size, so the instance's line height differs from the component's.
 */
function followingScene(raw: RawOverrideField, target: InstanceOccurrence): (keyof SceneNode)[] {
  if (target.properties.type !== 'TEXT') return []
  const units = target.properties.lineHeight?.units ?? 'PERCENT'
  const follows =
    (raw === 'fontName' && units === 'PERCENT') ||
    (raw === 'fontSize' && (units === 'PERCENT' || units === 'RAW'))
  return follows ? ['lineHeight'] : []
}

function recordPropertyClaims(
  graph: SceneGraph,
  nodes: ReadonlyMap<InstanceOccurrence, SceneNode>
): void {
  for (const [ownerOccurrence, owner] of nodes) {
    if (owner.type !== 'INSTANCE') continue
    for (const claim of ownerOccurrence.propertyClaims) {
      const targetOccurrence = resolveOccurrencePath(ownerOccurrence, claim.path)
      const target = nodes.get(targetOccurrence)
      if (!target) throw new Error('Unmaterialized property claim target')
      for (const raw of Object.keys(OVERRIDE_FIELDS) as RawOverrideField[]) {
        if (!(raw in claim.properties)) continue
        const field = OVERRIDE_FIELDS[raw]
        if (!claimApplies(field, claim.properties[raw], target)) continue
        const source = graph.getNode(target.componentId ?? '')
        for (const scene of [...field.scene, ...followingScene(raw, targetOccurrence)]) {
          const value = target[scene]
          // Plugin data is claimed whole: what it holds as the component does still follows it.
          if (field.kind === 'plugin-data' && isEqual(value, source?.[scene])) continue
          setInstanceOverride(
            owner.instanceOverrides,
            owner.id,
            target.id,
            scene,
            structuredClone(value)
          )
        }
        if (field.kind === 'paint')
          recordPaintBindingClaims(owner, target, field.scene[0], claim.properties[raw])
      }
      recordVariableBindingClaims(owner, target, claim.properties as NodeChange)
    }
  }
}
