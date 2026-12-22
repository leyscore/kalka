import { prepareClipboardImport, type CopiedRecords, type PastePlace } from './clipboard/fig-import'

export type { CopiedRecords, PastePlace } from './clipboard/fig-import'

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
export function importClipboardNodes(copied: CopiedRecords, place: PastePlace): string[] {
  const { plan, commit } = prepareClipboardImport(copied, place)
  commit()
  return plan.rootIds
}
