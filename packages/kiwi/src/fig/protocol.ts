/**
 * What Figma's multiplayer server and its files put around a Kiwi message: the numbers of its
 * enums, the marks that open compressed and framed data, and the first bytes that tell what a
 * message is without decoding it.
 */

/** An enum whose members are numbered from 0 in the order listed, as Figma's schema has them. */
function numbered<Name extends string>(...names: Name[]): Readonly<Record<Name, number>> {
  return Object.fromEntries(names.map((name, number) => [name, number])) as Record<Name, number>
}

// prettier-ignore
export const MESSAGE_TYPES = numbered(
  'JOIN_START', 'NODE_CHANGES', 'USER_CHANGES', 'JOIN_END', 'SIGNAL', 'STYLE', 'STYLE_SET',
  'JOIN_START_SKIP_RELOAD', 'NOTIFY_SHOULD_UPGRADE', 'UPGRADE_DONE', 'UPGRADE_REFRESH',
  'SCENE_GRAPH_QUERY', 'SCENE_GRAPH_REPLY', 'DIFF', 'CLIENT_BROADCAST'
)

// prettier-ignore
export const NODE_TYPES = numbered(
  'NONE', 'DOCUMENT', 'CANVAS', 'GROUP', 'FRAME', 'BOOLEAN_OPERATION', 'VECTOR', 'STAR', 'LINE',
  'ELLIPSE', 'RECTANGLE', 'REGULAR_POLYGON', 'ROUNDED_RECTANGLE', 'TEXT', 'SLICE', 'SYMBOL',
  'INSTANCE', 'STICKY', 'SHAPE_WITH_TEXT', 'CONNECTOR', 'CODE_BLOCK', 'WIDGET', 'STAMP', 'MEDIA',
  'HIGHLIGHT', 'SECTION', 'SECTION_OVERLAY', 'WASHI_TAPE', 'VARIABLE'
)

export const NODE_PHASES = numbered('CREATED', 'REMOVED')

// prettier-ignore
export const BLEND_MODES = numbered(
  'PASS_THROUGH', 'NORMAL', 'DARKEN', 'MULTIPLY', 'LINEAR_BURN', 'COLOR_BURN', 'LIGHTEN',
  'SCREEN', 'LINEAR_DODGE', 'COLOR_DODGE', 'OVERLAY', 'SOFT_LIGHT', 'HARD_LIGHT', 'DIFFERENCE',
  'EXCLUSION', 'HUE', 'SATURATION', 'COLOR', 'LUMINOSITY'
)

// prettier-ignore
export const PAINT_TYPES = numbered(
  'SOLID', 'GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND', 'IMAGE',
  'EMOJI', 'VIDEO'
)

/** The version of the multiplayer protocol these numbers are from. */
export const PROTOCOL_VERSION = 151

/** The session IDs Figma has been seen to give. */
export const SESSION_ID = { MIN: 10_000, MAX: 1_000_000 }

/** How a message starts, and how its variable-length integers are cut into bytes. */
export const KIWI = {
  /** Every message sets its first field, its type, so its first byte is that field's ID. */
  MESSAGE_MARKER: 1,
  /** The session's field in the message that opens a session. */
  SESSION_ID_FIELD: 2,
  VARINT_BITS_PER_BYTE: 7,
  VARINT_VALUE_MASK: 0b0111_1111,
  /** Set on each byte that another one follows. */
  VARINT_CONTINUE_BIT: 0b1000_0000
}

/** The integer at `position`, and the position after it; it ends early where the data does. */
export function parseVarint(data: Uint8Array, position: number): [value: number, position: number] {
  let end = position
  while (end < data.length && data[end] & KIWI.VARINT_CONTINUE_BIT) end++
  end = Math.min(end + 1, data.length)
  const value = data
    .subarray(position, end)
    .reduceRight(
      (high, byte) => (high << KIWI.VARINT_BITS_PER_BYTE) | (byte & KIWI.VARINT_VALUE_MASK),
      0
    )
  return [value, Math.max(end, position)]
}

export function isKiwiMessage({ length, 0: marker }: Uint8Array): boolean {
  return length > 1 && marker === KIWI.MESSAGE_MARKER
}

/** A message's type as its number in `MESSAGE_TYPES`, or null when the bytes are no message. */
export function getKiwiMessageType(message: Uint8Array): number | null {
  return isKiwiMessage(message) ? message[1] : null
}

function startsWith(data: Uint8Array, magic: Uint8Array): boolean {
  return magic.length <= data.length && magic.every((byte, index) => data[index] === byte)
}

/** The first bytes of a Zstandard frame. */
export const ZSTD_MAGIC = Uint8Array.of(0x28, 0xb5, 0x2f, 0xfd)

export function isZstdCompressed(data: Uint8Array): boolean {
  return startsWith(data, ZSTD_MAGIC)
}

/** Opens some messages, before their protocol version and their compressed data. */
export const FIG_WIRE_MAGIC = 'fig-wire'
const FIG_WIRE_BYTES = new TextEncoder().encode(FIG_WIRE_MAGIC)
const VERSION_SIZE = 4

export function hasFigWireHeader(data: Uint8Array): boolean {
  return startsWith(data, FIG_WIRE_BYTES)
}

/** The data after a `fig-wire` header and its version, or the data itself without one. */
export function skipFigWireHeader(data: Uint8Array): Uint8Array {
  return hasFigWireHeader(data) ? data.slice(FIG_WIRE_BYTES.length + VERSION_SIZE) : data
}

/** Where an editor connects to follow and change a file. */
export function buildMultiplayerURL(fileKey: string, trackingId = `ws-${Date.now()}`): string {
  const url = new URL(`/api/multiplayer/${fileKey}`, 'wss://www.figma.com')
  url.searchParams.set('role', 'editor')
  url.searchParams.set('version', `${PROTOCOL_VERSION}`)
  url.searchParams.set('recentReload', '0')
  url.searchParams.set('tracking_session_id', trackingId)
  return url.href
}
