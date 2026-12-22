import { omitBy } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

import { RESOLVER_VERSION, type DesignTokenGroup } from './types'

/** A mode's file, and the name the resolver lists it by. */
export interface ResolverMode {
  name: string
  path: string
  isDefault: boolean
}

/** Tokens the resolver lists together: a collection, or the styles, which have one file. */
export interface ResolverEntry {
  name: string
  modes: ResolverMode[]
}

/** A name inside a JSON pointer, which RFC 6901 has escape `~` and `/`. */
const pointer = (name: string) => name.replace(/~/g, '~0').replace(/\//g, '~1')

const reference = ($ref: string) => ({ $ref })

/**
 * The resolver that combines the files: a set for each entry with a single file, and for one
 * with several modes a modifier that chooses between them.
 */
export function resolverDocument(entries: readonly ResolverEntry[]): DesignTokenGroup {
  const sets: DesignTokenGroup = {}
  const modifiers: DesignTokenGroup = {}
  const resolutionOrder = entries.map(({ name, modes }) => {
    const [first, ...others] = modes
    if (others.length === 0) {
      sets[name] = { sources: [reference(first.path)] }
      return reference(`#/sets/${pointer(name)}`)
    }
    const contexts = modes.map((mode) => [mode.name, [reference(mode.path)]])
    const chosen = modes.find(({ isDefault }) => isDefault) ?? first
    modifiers[name] = { contexts: Object.fromEntries(contexts), default: chosen.name }
    return reference(`#/modifiers/${pointer(name)}`)
  })
  const lists = omitBy({ sets, modifiers }, isEmptyObject)
  return { version: RESOLVER_VERSION, ...lists, resolutionOrder }
}
