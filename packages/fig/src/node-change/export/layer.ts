import { KALKA_PLUGIN_DATA, type SceneNode } from '@kalka/scene-graph'
import type { GUID } from '@kalka/scene-graph/primitives'

import { mapToFigmaType } from '../basics'
import { exportHandoffFields } from '../handoff'
import {
  applyExportSettingsPluginData,
  applyHTMLElementPluginData,
  applyLibrarySourcePluginData,
  applyStylePluginData,
  applyTextPathBoxPluginData,
  keepPluginData,
  mergePluginData,
  serializePluginRelaunchData
} from '../plugin-export'
import { exportPrototypeFields, exportScrolling, uniqueInteractionIds } from '../prototype'
import { exportStrokeWidthProfile } from '../stroke-width'
import { exportVideoPlayback } from '../video'
import { writeBindings, writeVariableModes } from './bindings'
import type { OwnFieldWriters } from './claims'
import { writeComponentFields } from './component'
import { draftOf, type LayerDraft } from './draft'
import { writeGridLayout } from './grid'
import { writeInstance } from './instance'
import { writeLayout } from './layout'
import { writtenPaints } from './paints'
import { writeSavedFields } from './saved'
import type { ExportSession, KiwiNodeChange } from './session'
import { writeAppearance, writeOutlines, writtenBox } from './shape'
import { writeGlyphs, writeText } from './text'

/** Figma's type for a layer. Text along a path is one of its own, while it still has its glyphs. */
function writtenType(node: SceneNode): string {
  const isOnPath = node.type === 'TEXT' && node.textPathData !== null
  return isOnPath && node.derivedTextGlyphs?.length ? 'TEXT_PATH' : mapToFigmaType(node.type)
}

/** What happens when a layer is used; an instance says so only where it differs from its component. */
function writeInteractions({ session, node, record, saved }: LayerDraft): void {
  const { graph } = session
  const main =
    node.type === 'INSTANCE' && node.componentId ? graph.getNode(node.componentId) : undefined
  const isInherited = main && JSON.stringify(main.reactions) === JSON.stringify(node.reactions)
  exportPrototypeFields(isInherited ? { ...node, reactions: [] } : node, record, saved, {
    node: (id) => session.nodeGuid(id),
    variable: (id) => session.variableAlias(id),
    variableType: (id) => graph.variables.get(id)?.type,
    collection: (id) => session.collectionGuid(id),
    mode: (id) => session.modeGuid(id)
  })
  uniqueInteractionIds(record, session.writtenInteractions, () => session.newGuid())
  exportVideoPlayback(node.videoPlayback, record)
}

/** What Figma has no field for, kept as the data of a plugin beside what other topics put there. */
function writePluginData({ node, record }: LayerDraft): void {
  applyExportSettingsPluginData(node)
  applyLibrarySourcePluginData(node)
  applyHTMLElementPluginData(node)
  applyStylePluginData(node)
  applyTextPathBoxPluginData(node)
  if (node.pluginData.length > 0) record.pluginData = mergePluginData(node.pluginData)
  if (node.pluginRelaunchData.length > 0)
    record.pluginRelaunchData = serializePluginRelaunchData(node.pluginRelaunchData)
}

/** What a layer is drawn with beside its paints, which Figma has no field for. */
function writeDrawnData(node: SceneNode): void {
  keepPluginData(node, KALKA_PLUGIN_DATA.shader, node.shader)
  keepPluginData(node, KALKA_PLUGIN_DATA.strokeBrush, node.strokeBrush)
}

/** The parts of a layer an instance may change, each written as in the layer's own record. */
const OWN_FIELDS: OwnFieldWriters = {
  style(session, layer) {
    const draft = draftOf(session, layer)
    writeAppearance(draft)
    if (layer.type === 'TEXT') writeText(draft)
    writeLayout(draft)
    writeGridLayout(draft)
    exportScrolling(draft.node, draft.record)
    return draft.record
  },
  reactions(session, layer) {
    const draft = draftOf(session, layer)
    writeInteractions(draft)
    return { prototypeInteractions: draft.record.prototypeInteractions ?? [] }
  },
  pluginData(session, layer) {
    const draft = draftOf(session, layer)
    const { node, record } = draft
    if (node.type === 'TEXT')
      keepPluginData(node, KALKA_PLUGIN_DATA.textDirection, node.textDirection)
    else keepPluginData(node, KALKA_PLUGIN_DATA.layoutDirection, node.layoutDirection)
    writeDrawnData(node)
    writePluginData(draft)
    return { pluginData: record.pluginData ?? [] }
  }
}

/** The layers in one that have records after its own. */
function writtenChildren({ alone, graph }: ExportSession, layer: SceneNode): SceneNode[] {
  if (alone || layer.type === 'INSTANCE') return []
  return graph
    .getChildren(layer.id)
    .filter((child) => !child.internalOnly && child.sharedStyleType === null)
}

/**
 * The record of a layer, then those of the layers in it. What a file held and the layer does not
 * goes in after everything the layer says, and new GUIDs and blobs are numbered as they come up.
 */
export function writeLayer(
  session: ExportSession,
  layer: SceneNode,
  parent: GUID,
  index: number
): KiwiNodeChange[] {
  const draft = draftOf(session, layer)
  const { node, record } = draft
  const guid = session.nodeGuid(layer.id) ?? session.newGuid()
  Object.assign(record, {
    guid,
    parentIndex: { guid: parent, position: session.position(node, index) },
    phase: 'CREATED',
    type: writtenType(node),
    name: node.name,
    visible: node.visible,
    opacity: node.opacity,
    ...writtenBox(node)
  })
  if (node.sharedStyleType) record.styleType = node.sharedStyleType
  if (node.type === 'GROUP') record.resizeToFit = true
  if (node.type === 'CANVAS') record.pageType = 'DESIGN'
  if (node.type === 'BOOLEAN_OPERATION')
    record.booleanOperation =
      node.booleanOperation === 'EXCLUDE' ? 'XOR' : (node.booleanOperation ?? 'UNION')

  writeAppearance(draft)
  if (node.strokes.length > 0) record.strokePaints = writtenPaints(session, node, 'strokes')
  exportStrokeWidthProfile(node, record)
  if (node.type === 'TEXT') {
    writeText(draft)
    writeGlyphs(draft)
  }
  writeComponentFields(draft, writeLayer)
  writeInstance(draft, OWN_FIELDS, writeLayer)
  writeInteractions(draft)
  writeDrawnData(node)
  writeLayout(draft)
  writeGridLayout(draft)
  writeOutlines(draft)
  writeBindings(draft)
  writeSavedFields(draft)
  exportHandoffFields(session.graph, node, record, (id) => session.nodeGuid(id))
  writeVariableModes(draft)
  writePluginData(draft)

  const records = [record]
  writtenChildren(session, node).forEach((child, at) => {
    for (const inside of writeLayer(session, child, guid, at)) records.push(inside)
  })
  return records
}
