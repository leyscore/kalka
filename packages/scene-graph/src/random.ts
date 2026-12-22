/** How many values a 32-bit number takes. */
const UINT32_VALUES = 2 ** 32

function assertCount(name: string, value: number, least: number, kind: string): void {
  if (Number.isInteger(value) && value >= least) return
  throw new RangeError(`${name} must be a ${kind} integer`)
}

/** Random bytes, each written as two hexadecimal digits. */
export function randomHex(bytes = 16): string {
  assertCount('bytes', bytes, 0, 'non-negative')
  const drawn = crypto.getRandomValues(new Uint8Array(bytes))
  return Array.from(drawn, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Any 32-bit integer, negative ones included. */
export function randomInt(): number {
  const [drawn] = crypto.getRandomValues(new Int32Array(1))
  return drawn
}

/** A place in a list of `length` items, each as likely as the others. */
export function randomIndex(length: number): number {
  assertCount('length', length, 1, 'positive')
  // The draws that do not fill a last whole round would favor the first places, so they are redone.
  const wholeRounds = UINT32_VALUES - (UINT32_VALUES % length)
  for (;;) {
    const [drawn] = crypto.getRandomValues(new Uint32Array(1))
    if (drawn < wholeRounds) return drawn % length
  }
}
