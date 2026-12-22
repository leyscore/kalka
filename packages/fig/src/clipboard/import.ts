import { decode as decodeText, isValid as isBase64, toUint8Array } from 'js-base64'
import * as v from 'valibot'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { decompressFigKiwiData, parseFigKiwiChunks } from '@kalka/kiwi/fig/container'
import { ByteBuffer, compileSchema, decodeBinarySchema } from '@kalka/kiwi/schema-runtime'
import { Extent } from '@kalka/scene-graph/geometry'

import { idOf, parentIdOf } from '../instance-overrides/source-index'
import { isFigClipboardVisualType } from '../node-classification'

const ClipboardMetaJSON = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ pasteID: v.number(), fileKey: v.string(), dataType: v.string() })
)

/** What Figma copied: records as in a file, and the bytes they point at. */
export interface ParsedFigmaClipboard {
  meta: v.InferOutput<typeof ClipboardMetaJSON>
  nodes: NodeChange[]
  blobs: Uint8Array[]
  /** `STYLE_PROPERTIES` when properties were copied, which only Paste properties takes. */
  assetType: string
}

/** The part of a message that Figma puts between marks, in a comment of the HTML it copies. */
function markedPart(html: string, mark: string): string | undefined {
  const start = html.indexOf(`(${mark})`)
  if (start === -1) return undefined
  const from = start + mark.length + 2
  const end = html.indexOf(`(/${mark})`, from)
  if (end === -1) return undefined
  const text = html.slice(from, end)
  // Another application may have written it.
  if (!isBase64(text)) throw new TypeError('Invalid Base64 string')
  return text
}

/** The message, whose bytes only the schema that comes with it tells how to read. */
function readMessage(container: Uint8Array) {
  const chunks = parseFigKiwiChunks(container)
  if (!chunks) return null
  const [schema, message] = chunks.map(decompressFigKiwiData)
  const { decodeMessage } = compileSchema(decodeBinarySchema(new ByteBuffer(schema)))
  return (decodeMessage?.(message) ?? null) as {
    nodeChanges?: NodeChange[]
    blobs?: Array<{ bytes: Uint8Array | Record<string, number> }>
    pasteAssetType?: string
  } | null
}

/** Reads what Figma copied from the HTML of the clipboard; null for any other HTML. */
export async function parseFigmaClipboard(html: string): Promise<ParsedFigmaClipboard | null> {
  const description = markedPart(html, 'figmeta')
  const container = markedPart(html, 'figma')
  if (description === undefined || container === undefined) return null
  const meta = v.safeParse(ClipboardMetaJSON, decodeText(description))
  if (!meta.success) return null
  try {
    const message = readMessage(toUint8Array(container))
    if (!message) return null
    const { nodeChanges: nodes = [], blobs = [], pasteAssetType: assetType = 'UNKNOWN' } = message
    return {
      meta: meta.output,
      nodes,
      blobs: blobs.map(({ bytes }) =>
        bytes instanceof Uint8Array ? bytes : Uint8Array.from(Object.values(bytes))
      ),
      assetType
    }
  } catch {
    return null
  }
}

/** The box around copied layers, by those that are in no other. */
export function figmaNodesBounds(
  records: NodeChange[]
): { x: number; y: number; w: number; h: number } | null {
  const layers = records.filter(({ type }) => isFigClipboardVisualType(type))
  const ids = new Set(layers.map(idOf))
  const extent = new Extent()
  for (const layer of layers) {
    const parent = parentIdOf(layer)
    if (parent !== undefined && ids.has(parent)) continue
    const { m02: x, m12: y } = layer.transform ?? { m02: 0, m12: 0 }
    const { x: width, y: height } = layer.size ?? { x: 0, y: 0 }
    extent.addEdges(x, y, x + width, y + height)
  }
  if (extent.isEmpty) return null
  const { x, y, width: w, height: h } = extent.toRect()
  return { x, y, w, h }
}
