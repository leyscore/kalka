import { DEFAULT_SLOT_CONTENT, type ComponentPropAssignment } from '#fig/instance-overrides/types'
import { compact, isEqual, omit } from 'es-toolkit'

import {
  ownsSlotContent,
  slotPropertyId,
  type ComponentPropertyDefinition,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import type { GUID } from '@kalka/scene-graph/primitives'

import { sourceOf } from '../instance/geometry'
import type { ExportSession, KiwiNodeChange } from './session'

const SLOT_CONTENT = 'SLOT_CONTENT_ID'

/** Writes a layer and those in it, as the given child of the record of that GUID. */
export type LayerWriter = (
  session: ExportSession,
  layer: SceneNode,
  parent: GUID,
  index: number
) => KiwiNodeChange[]

function contentValue(guid: GUID) {
  const value = { slotContentIdValue: { guid } }
  return { value, dataType: SLOT_CONTENT, resolvedDataType: SLOT_CONTENT }
}

/** What defines a slot among a component's properties: it holds the component's own content. */
export function slotDefinition({ slotSettings }: ComponentPropertyDefinition) {
  const varValue = contentValue({ ...DEFAULT_SLOT_CONTENT })
  if (!slotSettings) return { varValue }
  const { displayEmptyByDefault: displayByDefault, ...settings } = slotSettings
  return { varValue, slotPropConfig: { ...settings, displayByDefault } }
}

/**
 * The frame an instance filled a slot of its own with. Nested instances fill theirs themselves,
 * and a slot in the content of another is written with that content.
 */
function filledSlot(graph: SceneGraph, parent: SceneNode, property: string): SceneNode | undefined {
  for (const layer of graph.getChildren(parent.id)) {
    const isFilled = ownsSlotContent(graph, layer)
    if (isFilled && slotPropertyId(layer) === property) return layer
    if (isFilled || layer.type === 'INSTANCE') continue
    const inside = filledSlot(graph, layer, property)
    if (inside) return inside
  }
  return undefined
}

interface ParameterMap {
  entries?: Array<{ variableField?: string }>
}

/** Marks a frame's record as content: what made the frame a slot of the component is left out. */
function asContent(record: KiwiNodeChange): KiwiNodeChange {
  const { entries = [] } = (record.parameterConsumptionMap ?? {}) as ParameterMap
  const others = entries.filter((entry) => entry.variableField !== SLOT_CONTENT)
  const content: KiwiNodeChange = {
    ...omit(record, ['componentPropRefs', 'parameterConsumptionMap']),
    isSlotContent: true
  }
  if (others.length > 0) content.parameterConsumptionMap = { entries: others }
  return content
}

/**
 * Fills a slot property of an instance: Figma gives it the GUID of a frame on the internal
 * canvas. Undefined for a slot that keeps the component's content, or when the caller has nowhere
 * to put the frame.
 */
export function slotAssignment(
  session: ExportSession,
  instance: SceneNode,
  property: string,
  writeLayer: LayerWriter
): ComponentPropAssignment | undefined {
  const defID = session.propertyGuid(property)
  const frame = session.slotContent && filledSlot(session.graph, instance, property)
  if (!frame) return undefined
  const [root, ...inside] = writeLayer(session, frame, { ...DEFAULT_SLOT_CONTENT }, 0)
  if (!root.guid) return undefined
  session.slotContent.push(asContent(root), ...inside)
  return { defID, varValue: contentValue(root.guid) }
}

/** What tells two layers apart without changing what they show. */
const IDENTITY = [
  'id',
  'parentId',
  'childIds',
  'source',
  'instanceOverrides'
] as const satisfies ReadonlyArray<keyof SceneNode>

function sameLayers(graph: SceneGraph, one: SceneNode, other: SceneNode): boolean {
  const layers = graph.getChildren(one.id)
  const others = graph.getChildren(other.id)
  return (
    layers.length === others.length &&
    layers.every((layer, index) => {
      const match = others[index]
      return (
        isEqual(omit(layer, IDENTITY), omit(match, IDENTITY)) && sameLayers(graph, layer, match)
      )
    })
  )
}

/**
 * The slots an instance fills inside another one, which has to say so for it: the nested instance
 * has no record. Content it shows because the component has it there needs no saying.
 */
export function nestedSlotAssignments(
  session: ExportSession,
  around: SceneNode,
  nested: SceneNode,
  writeLayer: LayerWriter
): ComponentPropAssignment[] {
  const { graph, properties } = session
  const source = sourceOf(graph, around, nested)
  const filled = Object.keys(nested.componentPropertyAssignments).filter((property) => {
    if (properties.get(property)?.type !== 'SLOT') return false
    const content = filledSlot(graph, nested, property)
    const original = source && filledSlot(graph, source, property)
    return content && !(original && sameLayers(graph, content, original))
  })
  return compact(filled.map((property) => slotAssignment(session, nested, property, writeLayer)))
}

/**
 * Puts the slot contents among records on a canvas, the internal one or that of a clipboard's
 * dependencies, after the `firstIndex` layers it has.
 */
export function placeSlotContent(
  records: readonly KiwiNodeChange[],
  canvas: GUID,
  firstIndex: number,
  position: (index: number) => string
): void {
  records
    .filter((record) => record.isSlotContent === true)
    .forEach((record, index) => {
      record.parentIndex = { guid: canvas, position: position(firstIndex + index) }
    })
}
