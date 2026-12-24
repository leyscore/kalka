import type { VNode } from 'vue'

import { fuzzySearch } from '@kalka/vue'

/** A choice of the searchable picker. */
export interface AppPickerItem {
  value: string
  label: string
  /** A second line under the label, where the list has room for one. */
  description?: string
  /** Items keep their order; a group shows where its first item does. */
  group?: string
  disabled?: boolean
}

/** A choice of a searchable select, whose value shows under its label where they differ. */
export interface AppComboboxOption extends AppPickerItem {
  /** A short note on the trailing edge, such as a size or a provider. */
  meta?: string
}

/** What a searchable picker says, apart from its choices. */
export interface PickerWording {
  searchPlaceholder: string
  /** Shown when the search finds nothing. */
  emptyLabel: string
  /** Names the close button; "Close" in the app's language when left out. */
  closeLabel?: string
}

/** What a picker's owner may draw before each choice, such as an icon or a color. */
export interface PickerItemSlots {
  leading?(props: { item: AppPickerItem }): VNode[]
}

/** The choices a typed query leaves, best match first; all of them while nothing is typed. */
export function searchOptions<Option extends object>(
  options: Option[],
  fields: Extract<keyof Option, string>[],
  query: string
): Option[] {
  const term = query.trim()
  return term ? fuzzySearch(options, fields, term) : options
}

/**
 * Splits a list into consecutive groups by `group`, keeping the list's order: each group appears
 * where its first entry does, and entries without a group form the unnamed `''` group.
 */
export function groupInOrder<Entry extends { group?: string }>(
  entries: readonly Entry[]
): [group: string, entries: Entry[]][] {
  const groups = new Map<string, Entry[]>()
  for (const entry of entries) {
    const name = entry.group ?? ''
    const members = groups.get(name)
    if (members) members.push(entry)
    else groups.set(name, [entry])
  }
  return [...groups]
}

/**
 * The index a row step lands on in a grid of `columns` laid out from a flat list of `count`:
 * the same column one row up or down, held at the first and last entries. With nothing
 * highlighted (`from` is -1) any step starts at the first entry.
 */
export function stepRow(from: number, rows: number, columns: number, count: number): number {
  if (from === -1) return 0
  return Math.min(Math.max(from + rows * columns, 0), count - 1)
}
