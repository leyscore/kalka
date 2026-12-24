import type { PrimitiveProps } from 'reka-ui'
import type { ComputedRef, VNode } from 'vue'

import type { Effect, Fill, Stroke } from '@kalka/scene-graph'

type PropertyListItems = { fills: Fill; strokes: Stroke; effects: Effect }

/** The layer properties that hold a list, and what each one lists. */
export type PropertyListItemMap = PropertyListItems
export type PropertyListKey = keyof PropertyListItems
export type PropertyListItemFor<Key extends PropertyListKey> = PropertyListItems[Key]
export type PropertyListPatchFor<Key extends PropertyListKey> = Partial<PropertyListItems[Key]>
/** What a row is keyed by. */
export type PropertyListIdentity = string | number

type KeyOf<Key extends PropertyListKey> = (
  item: PropertyListItemMap[Key],
  index: number
) => PropertyListIdentity

/** What a row reports, its index first. */
export type PropertyListItemEvents<Key extends PropertyListKey> = {
  /** Puts another item in the row's place. */
  update: [index: number, item: PropertyListItemFor<Key>]
  /** Changes some of the item's fields. */
  patch: [index: number, changes: PropertyListPatchFor<Key>]
  remove: [index: number]
  toggleVisibility: [index: number]
}

/** What the list reports: the edits of its rows, plus one added and one moved. */
export type PropertyListEvents<Key extends PropertyListKey> = PropertyListItemEvents<Key> & {
  add: [item: PropertyListItemFor<Key>]
  reorder: [fromIndex: number, toIndex: number]
}

type EditOf<Event extends unknown[]> = (...args: Event) => void
type EditOfRow<Event extends unknown[]> = Event extends [number, ...infer Rest]
  ? (...args: Rest) => void
  : never

/** Edits of one item of the list. */
export type PropertyListItemActions<Key extends PropertyListKey> = {
  [Name in keyof PropertyListItemEvents<Key>]: EditOfRow<PropertyListItemEvents<Key>[Name]>
}

/** Edits of the whole list: those of an item, by its index, plus adding and moving one. */
export type PropertyListActions<Key extends PropertyListKey> = {
  [Name in keyof PropertyListEvents<Key>]: EditOf<PropertyListEvents<Key>[Name]>
}

type ListState = Record<'isMixed' | 'disabled', ComputedRef<boolean>>

export interface PropertyListContext<
  Key extends PropertyListKey = PropertyListKey
> extends ListState {
  propKey: Key
  items: ComputedRef<PropertyListItemFor<Key>[]>
  keyOf: KeyOf<Key>
  actions: PropertyListActions<Key>
}

export interface PropertyListRootProps<Key extends PropertyListKey> {
  /** The property listed, which gives slots and actions the exact type of its items. */
  propKey: Key
  /** The items, kept by the owner. */
  items: PropertyListItemMap[Key][]
  /** The selected layers do not all hold the same list. @default false */
  mixed?: boolean
  /** Ignores every edit. @default false */
  disabled?: boolean
  /** Gives rows a key that survives reordering; the index is used without it. */
  getKey?: KeyOf<Key>
  /** Accessible name, for the owner to put on the element it renders. */
  label?: string
}

export interface PropertyListRootSlotProps<Key extends PropertyListKey> {
  items: PropertyListItemMap[Key][]
  isMixed: boolean
  disabled: boolean
  keyOf: KeyOf<Key>
  actions: PropertyListActions<Key>
}

export interface PropertyListRootSlots<Key extends PropertyListKey> {
  default?(list: PropertyListRootSlotProps<Key>): VNode[]
}

export interface PropertyListPartProps<Key extends PropertyListKey> {
  /** The same property as the list around it, which types the part's item. */
  propKey: Key
  /** The element or component to render. @default 'button' */
  as?: PrimitiveProps['as']
  /** Render the part's only child, with the part's behavior added to it. @default false */
  asChild?: boolean
  /** Turns off this part only. @default false */
  disabled?: boolean
}

/** A row: its item, or none once it is removed, and how it stands. */
export type PropertyListItemSlotProps<Key extends PropertyListKey> = Record<
  'hidden' | 'dragging' | 'disabled',
  boolean
> & {
  index: number
  item: PropertyListItemMap[Key] | undefined
  actions: PropertyListItemActions<Key>
}
