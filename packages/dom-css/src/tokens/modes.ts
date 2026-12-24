import { claimName } from '#dom-css/names'

import type { VariableCollection, VariableCollectionMode } from '@kalka/scene-graph'

import { tokenSlug } from './names'

/** A mode written as an identifier: its name, or its id when the name has no letter or digit. */
function ownSlug(mode: VariableCollectionMode): string {
  // An id such as `1:2` is not an identifier either, so it goes through the same cleaning.
  return tokenSlug(mode.name) || `mode-${tokenSlug(mode.modeId) || 'unnamed'}`
}

/**
 * The mode's identifier within its collection, for selectors and variants. Modes that would share
 * one, `Dark` and `dark!` say, are told apart by a number, counted in the collection's order.
 */
export function modeSlug(collection: VariableCollection, mode: VariableCollectionMode): string {
  const taken = new Set<string>()
  for (const candidate of collection.modes) {
    const slug = claimName(ownSlug(candidate), taken, { separator: '-' })
    if (candidate.modeId === mode.modeId) return slug
  }
  return ownSlug(mode)
}

/** The attribute a collection's modes go by when the document names none, such as `data-theme`. */
export const attributeForCollection = (name: string) => `data-${tokenSlug(name) || 'mode'}`

/**
 * How a mode with no condition of its own is turned on: by an attribute, for the element that has
 * it and all inside, which a stylesheet finds by the selector.
 */
export function modeSwitch(collection: VariableCollection, mode: VariableCollectionMode) {
  const attribute = collection.modeAttribute ?? attributeForCollection(collection.name)
  const value = modeSlug(collection, mode)
  return { attribute, value, selector: `[${attribute}="${value}"]` }
}
