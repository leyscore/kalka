import { DEFAULT_STROKE_WEIGHT, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import type { GUID } from '@kalka/scene-graph/primitives'

import { writeLayer } from './export/layer'
import { ExportSession, type KiwiNodeChange, type SceneNodeToKiwiOptions } from './export/session'

export {
  buildFigKiwi,
  decompressFigKiwiDataAsync,
  FIG_KIWI_DEFAULT_VERSION,
  parseFigKiwiChunks
} from '@kalka/kiwi/fig/container'

/**
 * A layer's `.fig` record, then those of the layers in it. The options hold what the records of
 * one file share, so pass the same ones for every layer of the file.
 */
export function sceneNodeToKiwi(
  node: SceneNode,
  parentGuid: GUID,
  childIndex: number,
  localIdCounter: { value: number },
  graph: SceneGraph,
  blobs: Uint8Array[],
  options: SceneNodeToKiwiOptions = {}
): KiwiNodeChange[] {
  const session = new ExportSession(graph, blobs, localIdCounter, options)
  return writeLayer(session, node, parentGuid, childIndex)
}

/** What Figma saves of the document and its pages as it does of any layer. */
function rootRecord(guid: GUID, type: string, name: string): KiwiNodeChange {
  return {
    guid,
    type,
    name,
    phase: 'CREATED',
    visible: true,
    opacity: 1,
    transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
    strokeWeight: DEFAULT_STROKE_WEIGHT,
    strokeAlign: 'CENTER',
    strokeJoin: 'MITER'
  }
}

export function makeDocumentNodeChange(
  guid: GUID,
  documentColorSpace: 'srgb' | 'display-p3' = 'display-p3'
): KiwiNodeChange {
  const documentColorProfile = documentColorSpace === 'srgb' ? 'SRGB' : 'DISPLAY_P3'
  return { ...rootRecord(guid, 'DOCUMENT', 'Document'), documentColorProfile }
}

export function makeCanvasNodeChange(
  guid: GUID,
  parentGuid: GUID,
  position: string,
  name: string,
  extra?: Record<string, unknown>
): KiwiNodeChange {
  const parentIndex = { guid: parentGuid, position }
  return { ...rootRecord(guid, 'CANVAS', name), parentIndex, pageType: 'DESIGN', ...extra }
}
