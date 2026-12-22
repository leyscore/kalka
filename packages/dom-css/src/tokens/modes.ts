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

/** The attribute that switches a collection's modes when the document names none: `data-theme`. */
export function defaultModeAttributeName(collection: VariableCollection): string {
  return `data-${tokenSlug(collection.name) || 'mode'}`
}

/** What to set on an element to put it, and what is inside it, in a mode without a condition. */
export function modeAttribute(
  collection: VariableCollection,
  mode: VariableCollectionMode
): { name: string; value: string } {
  const name = collection.modeAttribute ?? defaultModeAttributeName(collection)
  return { name, value: modeSlug(collection, mode) }
}

/** The selector of elements put in a mode by its attribute: `[data-theme="dark"]`. */
export function defaultModeCondition(
  collection: VariableCollection,
  mode: VariableCollectionMode
): string {
  const { name, value } = modeAttribute(collection, mode)
  return `[${name}="${value}"]`
}
