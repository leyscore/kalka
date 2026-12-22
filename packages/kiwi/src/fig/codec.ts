import {
  compileSchema,
  encodeBinarySchema,
  type RuntimeCodec,
  type RuntimeMessage
} from '../schema-runtime'
import { decompressFigKiwiData } from './container'
import { getKiwiMessageType, isZstdCompressed } from './protocol'
import type { FigmaMessage, NodeChange, Paint } from './records'
import figmaSchema from './schema'
import type { Color } from './types'

export { parseVariableId } from './guid'
export type * from './records'
export type { Color, GUID, Matrix, Vector } from './types'

/** The functions `compileSchema` makes for the types of Figma's schema that Kalka uses alone. */
interface FigmaCodec {
  encodeMessage(message: object): Uint8Array
  decodeMessage(data: Uint8Array): RuntimeMessage
  encodeNodeChange(record: object): Uint8Array
  encodePaint(paint: object): Uint8Array
}

let codec: (RuntimeCodec & FigmaCodec) | undefined

/** Compiles Figma's schema, which encoding and decoding with it need done once. */
export async function initCodec(): Promise<void> {
  codec ??= compileSchema(figmaSchema) as RuntimeCodec & FigmaCodec
}

export function isCodecReady(): boolean {
  return codec !== undefined
}

export function getCompiledSchema(): FigmaCodec {
  if (codec) return codec
  throw new Error('Codec not initialized. Call initCodec() first.')
}

/** Figma's schema in the binary form a file or a paste carries. */
export function getSchemaBytes(): Uint8Array {
  return encodeBinarySchema(figmaSchema)
}

/** Messages are sent as they are encoded; `decompress` reads both these and compressed ones. */
export function compress(message: Uint8Array): Uint8Array {
  return message
}

export function decompress(data: Uint8Array): Uint8Array {
  return isZstdCompressed(data) ? decompressFigKiwiData(data) : data
}

export function encodeMessage(message: FigmaMessage): Uint8Array {
  return compress(getCompiledSchema().encodeMessage(message))
}

export function decodeMessage(data: Uint8Array): FigmaMessage {
  const message: object = getCompiledSchema().decodeMessage(decompress(data))
  return message as FigmaMessage
}

/** A message's type as its number in `MESSAGE_TYPES`, without decoding the rest; null if none. */
export function peekMessageType(data: Uint8Array): number | null {
  try {
    return getKiwiMessageType(decompress(data))
  } catch {
    return null
  }
}

/** The message that carries records, as a file or a clipboard holds it. */
export function nodeChangesMessage(
  nodeChanges: NodeChange[],
  sender: Partial<Pick<FigmaMessage, 'sessionID' | 'ackID' | 'reconnectSequenceNumber'>> = {}
): FigmaMessage {
  const first = { sessionID: 0, ackID: 1, reconnectSequenceNumber: 0 }
  return { type: 'NODE_CHANGES', ...first, ...sender, nodeChanges }
}

/** A new layer: who it is, where it goes, its box, and the look it does not leave to defaults. */
type NewLayer = Record<
  'sessionID' | 'localID' | 'parentSessionID' | 'parentLocalID' | 'x' | 'y' | 'width' | 'height',
  number
> &
  Record<'type' | 'name', string> &
  Partial<Record<'fill' | 'stroke', Color>> &
  Partial<Record<'strokeWeight' | 'cornerRadius' | 'opacity', number>> & { position?: string }

function solid(color: Color): Paint[] {
  return [{ type: 'SOLID', color, opacity: 1, visible: true, blendMode: 'NORMAL' }]
}

/** The record that adds a layer to a file. */
export function createNodeChange(layer: NewLayer): NodeChange {
  const { type, name, fill, stroke, cornerRadius, opacity = 1 } = layer
  const record: NodeChange = {
    guid: { sessionID: layer.sessionID, localID: layer.localID },
    phase: 'CREATED',
    parentIndex: {
      guid: { sessionID: layer.parentSessionID, localID: layer.parentLocalID },
      position: layer.position || '!'
    },
    type,
    name,
    visible: true,
    opacity,
    size: { x: layer.width, y: layer.height },
    transform: { m00: 1, m01: 0, m02: layer.x, m10: 0, m11: 1, m12: layer.y }
  }
  if (fill) record.fillPaints = solid(fill)
  if (stroke)
    Object.assign(record, { strokePaints: solid(stroke), strokeWeight: layer.strokeWeight ?? 1 })
  if (cornerRadius !== undefined) record.cornerRadius = cornerRadius
  return record
}
