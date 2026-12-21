import { isEqualWith } from 'es-toolkit/predicate'

/** Half the step a colour channel loses when CSS stores it on eight bits. */
const COLOUR_ROUNDING = 1 / 510

const isRecord = (value: object): value is Record<string, unknown> => {
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

const closeNumbers = (left: unknown, right: unknown) =>
  typeof left === 'number' && typeof right === 'number' ? sameValue(left, right) : undefined

function sameItems(left: readonly unknown[], right: readonly unknown[]): boolean {
  if (left.length !== right.length) return false
  for (let at = 0; at < left.length; at++) if (!sameValue(left[at], right[at])) return false
  return true
}

function sameEntries(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  const names = Object.keys(left)
  if (names.length !== Object.keys(right).length) return false
  for (const name of names)
    if (!Object.hasOwn(right, name) || !sameValue(left[name], right[name])) return false
  return true
}

/**
 * Deep equality of two field values, where numbers a CSS round trip could have rounded apart
 * are the same. A comparison of two documents asks this for every field of every layer, so the
 * plain data layers are made of is compared here and only the rest goes to es-toolkit.
 */
export function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (typeof left === 'number' && typeof right === 'number')
    return Math.abs(left - right) <= COLOUR_ROUNDING || Object.is(left, right)
  if (typeof left !== 'object' || typeof right !== 'object' || !left || !right) return false
  if (Array.isArray(left) && Array.isArray(right)) return sameItems(left, right)
  if (isRecord(left) && isRecord(right)) return sameEntries(left, right)
  return isEqualWith(left, right, closeNumbers)
}

/** The keys whose values differ between two records, `left`'s first; one unset reads as undefined. */
export function differingKeys<T extends object>(
  left: T,
  right: T,
  ignored: ReadonlySet<string>
): (keyof T & string)[] {
  const differing: (keyof T & string)[] = []
  let onlyRight = Object.keys(right).length - Object.keys(left).length
  for (const key in left) {
    // Most fields are equal primitives: only the others are worth a lookup and a deep look.
    if (left[key] === right[key] && right[key] !== undefined) continue
    const value = right[key]
    if (value === undefined && !Object.hasOwn(right, key)) onlyRight++
    if (!ignored.has(key) && !sameValue(left[key], value)) differing.push(key)
  }
  if (onlyRight === 0) return differing
  for (const key in right) {
    if (right[key] === undefined || Object.hasOwn(left, key) || ignored.has(key)) continue
    differing.push(key)
  }
  return differing
}
