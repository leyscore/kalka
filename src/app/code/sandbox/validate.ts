import type { DesignJSXValidationLimits } from './types'

const NO_ELEMENT = 'Design JSX must return an Kalka element.'
/** Keys that could reach an object's prototype once the output is copied. */
const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

const encoder = new TextEncoder()

function isPlain(value: object): value is Record<string, unknown> {
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
}

const isElement = (value: object) => 'type' in value && 'props' in value && 'children' in value

function check(allowed: boolean, problem: string): asserts allowed {
  if (!allowed) throw new Error(problem)
}

/**
 * Checks what a program returned before the app reads it: plain data within the limits. The
 * sandbox checks its own output first, but this side does not rely on it.
 */
export function validateDesignJSXOutput(
  output: unknown,
  limits: DesignJSXValidationLimits
): unknown[] {
  let bytes = 0
  let elements = 0

  function spend(size: number) {
    bytes += size
    check(bytes <= limits.outputBytes, 'Design JSX output is too large.')
  }

  function visitObject(value: object, depth: number) {
    if (Array.isArray(value)) {
      spend(2 + Math.max(0, value.length - 1))
      check(
        value.length <= limits.arrayLength,
        'Design JSX output contains an array that is too long.'
      )
      for (const item of value) visit(item, depth + 1)
      return
    }
    check(isPlain(value), 'Design JSX output must contain plain structured data only.')
    const entries = Object.entries(value)
    spend(2 + Math.max(0, entries.length - 1))
    check(
      entries.length <= limits.objectKeys,
      'Design JSX output contains too many object properties.'
    )
    for (const [key] of entries)
      check(!BLOCKED_KEYS.has(key), `Design JSX output contains blocked key "${key}".`)
    if (isElement(value)) elements += 1
    check(elements <= limits.elements, 'Design JSX output has too many elements.')
    for (const [key, item] of entries) {
      spend(key.length)
      visit(item, depth + 1)
    }
  }

  function visit(value: unknown, depth: number) {
    check(depth <= limits.depth, 'Design JSX output is too deeply nested.')
    if (value === null || typeof value === 'boolean') return spend(String(value).length)
    if (typeof value === 'number') {
      check(Number.isFinite(value), 'Design JSX output contains an invalid number.')
      return spend(8)
    }
    if (typeof value === 'string') {
      check(
        value.length <= limits.stringLength,
        'Design JSX output contains a string that is too long.'
      )
      return spend(encoder.encode(value).byteLength)
    }
    check(typeof value === 'object', 'Design JSX output must contain plain structured data only.')
    visitObject(value, depth)
  }

  check(output !== undefined, NO_ELEMENT)
  const roots: unknown[] = Array.isArray(output) ? output : [output]
  check(roots.length > 0, NO_ELEMENT)
  visit(roots, 0)
  return roots
}
