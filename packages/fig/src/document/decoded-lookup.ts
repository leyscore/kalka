import type { GuidLookup } from '../instance-overrides/source-index'

/**
 * Looks things up and turns what it finds into something else, such as the header of a record
 * into the whole record: only what is asked for is decoded.
 */
export function decodedLookup<From, To>(
  source: GuidLookup<From>,
  decode: (found: From) => To
): GuidLookup<To> {
  return {
    get: (id) => {
      const found = source.get(id)
      return found === undefined ? undefined : decode(found)
    },
    has: (id) => source.has(id),
    keys: () => source.keys()
  }
}
