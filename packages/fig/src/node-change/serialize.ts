import { DEFAULT_STROKE_WEIGHT } from '@kalka/scene-graph'
import type { GUID } from '@kalka/scene-graph/primitives'

import type { KiwiNodeChange } from './export/session'

export {
  buildFigKiwi,
  decompressFigKiwiDataAsync,
  FIG_KIWI_DEFAULT_VERSION,
  parseFigKiwiChunks
} from '@kalka/kiwi/fig/container'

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

/** A page's record, at `position` among the pages of the document `parent`. */
export function makeCanvasNodeChange(
  guid: GUID,
  { parent, position }: { parent: GUID; position: string },
  page: Record<string, unknown> & { name: string }
): KiwiNodeChange {
  const place = { parentIndex: { guid: parent, position }, pageType: 'DESIGN' }
  return { ...rootRecord(guid, 'CANVAS', page.name), ...place, ...page }
}
