import type { Component } from 'vue'

/** The keys of a shortcut, each shown on its own. */
export interface CommandPaletteShortcut {
  keys: string[]
}

export interface CommandPaletteItem {
  id: string
  label: string
  description?: string
  /** Other words a search finds the item by. */
  keywords?: string[]
  icon?: Component
  shortcut?: CommandPaletteShortcut
  disabled?: boolean
  /** Listed only when the search query matches it, not in the unfiltered list. */
  searchOnly?: boolean
  /** A step the item opens in place of running, such as the list of pages to go to. */
  children?: CommandPaletteItem[]
  onSelect?: () => void
}

export interface CommandPaletteGroup {
  id: string
  label?: string
  items: CommandPaletteItem[]
}

/** The palette's own words, translated by its owner. */
export type CommandPaletteLabels = Record<
  'searchPlaceholder' | 'searchLabel' | 'paletteLabel' | 'empty' | 'back',
  string
>

type CommandPalettePart =
  | 'root'
  | 'back'
  | 'searchWrapper'
  | 'search'
  | 'content'
  | 'viewport'
  | 'group'
  | 'label'
  | 'item'
  | 'itemIcon'
  | 'itemLabel'
  | 'itemDescription'
  | 'shortcut'
  | 'key'
  | 'empty'

/** Classes for the palette's parts. */
export type CommandPaletteUI = Partial<Record<CommandPalettePart, string>>

export interface UseCommandPaletteOptions {
  groups: CommandPaletteGroup[]
  /** The most items listed at once. A step the user opened lists all of its own. */
  resultLimit?: number
}
