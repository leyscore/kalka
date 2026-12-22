import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { SceneGraph } from '@kalka/scene-graph'

import { prepareClipboardImport } from './clipboard/fig-import'

/** Copying for Figma has to be quick, so its schema loads ahead of the first copy. */
export { initCodec as prefetchFigmaSchema } from '@kalka/kiwi/fig/codec'
export {
  figmaNodesBounds,
  parseFigmaClipboard,
  type FigmaClipboardAssetType
} from '@kalka/fig/clipboard'
export { buildFigmaClipboardHTML } from './clipboard/figma'
export {
  buildKalkaClipboardHTML,
  parseKalkaClipboard,
  type KalkaClipboardData,
  type TextPictureBuilder
} from './clipboard/kalka'

/** Adds layers read from Figma's clipboard to a document; returns the IDs of the outermost. */
export function importClipboardNodes(
  records: NodeChange[],
  graph: SceneGraph,
  parentId: string,
  offsetX = 0,
  offsetY = 0,
  blobs: Uint8Array[] = []
): string[] {
  const { plan, commit } = prepareClipboardImport(records, graph, parentId, blobs, offsetX, offsetY)
  commit()
  return plan.rootIds
}
