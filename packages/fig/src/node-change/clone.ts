function isPlain(value: object): value is Record<string, unknown> {
  return Object.getPrototypeOf(value) === Object.prototype
}

/**
 * Copies a record deeply, so that changing what is read from it leaves the archive as it is.
 * Records are plain data, and walking them is several times quicker than `structuredClone`,
 * which was the largest cost of opening a page; it still copies bytes and anything else.
 */
export function cloneRecord<T>(value: T): T
export function cloneRecord(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) return value.map((item: unknown) => cloneRecord(item))
  if (!isPlain(value)) return structuredClone(value)
  const copy: Record<string, unknown> = {}
  for (const field of Object.keys(value)) {
    const held = value[field]
    copy[field] = typeof held === 'object' ? cloneRecord(held) : held
  }
  return copy
}
