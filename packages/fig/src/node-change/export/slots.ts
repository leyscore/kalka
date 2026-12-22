import { DEFAULT_SLOT_CONTENT, type ComponentPropAssignment } from '#fig/instance-overrides/types'
import { omit } from 'es-toolkit/object'

import {
  ownsSlotContent,
  slotPropertyId,
  type ComponentPropertyDefinition,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import type { GUID } from '@kalka/scene-graph/primitives'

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

/** The frame an instance filled a slot of its own with; nested instances fill theirs themselves. */
function filledSlot(graph: SceneGraph, parent: SceneNode, property: string): SceneNode | undefined {
  for (const layer of graph.getChildren(parent.id)) {
    if (slotPropertyId(layer) === property && ownsSlotContent(graph, layer)) return layer
    const inside = layer.type === 'INSTANCE' ? undefined : filledSlot(graph, layer, property)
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
