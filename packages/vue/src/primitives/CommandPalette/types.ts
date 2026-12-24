import type { Component } from 'vue'

/** The keys of a shortcut, each shown on its own. */
export interface CommandPaletteShortcut {
  keys: string[]
}

/** What a search reads of an item. */
interface CommandPaletteWords {
  label: string
  description?: string
  /** Other words a search finds the item by. */
  keywords?: string[]
}

export interface CommandPaletteItem extends CommandPaletteWords {
  id: string
  icon?: Component
  /** Stays out of the list until a search finds it. */
  searchOnly?: boolean
  /** Listed, but neither runs nor opens. */
  disabled?: boolean
  shortcut?: CommandPaletteShortcut
  /** Runs the item. */
  onSelect?(): void
  /** A step the item opens in place of running, such as the list of pages to go to. */
  children?: CommandPaletteItem[]
}

/** Items listed together, under a label if they have one. */
export type CommandPaletteGroup = Pick<CommandPaletteItem, 'id'> &
  Partial<Pick<CommandPaletteItem, 'label'>> & { items: CommandPaletteItem[] }

export interface CommandPaletteProps extends UseCommandPaletteOptions {
  labels: CommandPaletteLabels
  /** Shown in the empty search field, in place of the one in `labels`. */
  placeholder?: string
  ui?: CommandPaletteUI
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
