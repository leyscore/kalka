const HEX_PAIRS = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, '0'))

/** The bytes a hexadecimal text such as an image's name stands for. */
export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 === 1) throw new Error('Hex string must contain an even number of characters')
  return Uint8Array.from({ length: hex.length / 2 }, (_, index) => {
    const byte = Number.parseInt(hex.slice(2 * index, 2 * index + 2), 16)
    if (Number.isNaN(byte)) throw new Error('Hex string contains invalid characters')
    return byte
  })
}

/** Bytes as hexadecimal, by the engine's own method where it has one: Node.js 22 does not. */
export function bytesToHex(bytes: Uint8Array): string {
  if (typeof bytes.toHex === 'function') return bytes.toHex()
  let hex = ''
  for (const byte of bytes) hex += HEX_PAIRS[byte]
  return hex
}
