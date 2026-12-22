import { deflateSync } from 'fflate'
import { encode, fromUint8Array } from 'js-base64'

import { getCompiledSchema, getSchemaBytes } from '@kalka/kiwi/fig/codec'
import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { buildFigKiwi } from '../node-change'

/** What a clipboard payload is for: layers to paste, or Copy properties' look for Paste properties. */
export type FigmaClipboardAssetType = 'UNKNOWN' | 'STYLE_PROPERTIES'

/**
 * The HTML that Figma pastes as layers. The records come as they should be pasted: nothing here
 * measures text or looks for fonts.
 */
export function encodeFigmaClipboard(
  nodeChanges: NodeChange[],
  blobs: Uint8Array[],
  pasteID: number,
  assetType: FigmaClipboardAssetType = 'UNKNOWN'
): string {
  const message = {
    type: 'NODE_CHANGES',
    sessionID: 0,
    ackID: 0,
    pasteID,
    pasteFileKey: 'kalka',
    pasteAssetType: assetType,
    nodeChanges,
    blobs: blobs.map((bytes) => ({ bytes }))
  }
  const binary = buildFigKiwi(
    deflateSync(getSchemaBytes()),
    getCompiledSchema().encodeMessage(message)
  )
  const meta = encode(JSON.stringify({ fileKey: 'kalka', pasteID, dataType: 'scene' }))
  return `<meta charset='utf-8'><span data-metadata="<!--(figmeta)${meta}(/figmeta)-->"></span><span data-buffer="<!--(figma)${fromUint8Array(binary)}(/figma)-->"></span>`
}
