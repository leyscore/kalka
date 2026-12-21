import type { PrimitiveProps } from 'reka-ui'
import type { ComputedRef, VNode } from 'vue'

import type { Effect, Fill, Stroke } from '@kalka/scene-graph'

/** The layer properties that hold a list, and what each one lists. */
export interface PropertyListItemMap {
  fills: Fill
  strokes: Stroke
  effects: Effect
}

export type PropertyListKey = keyof PropertyListItemMap
export type PropertyListItemFor<Key extends PropertyListKey> = PropertyListItemMap[Key]
export type PropertyListPatchFor<Key extends PropertyListKey> = Partial<PropertyListItemMap[Key]>
/** What a row is keyed by. */
export type PropertyListIdentity = string | number

type KeyOf<Key extends PropertyListKey> = (
  item: PropertyListItemMap[Key],
  index: number
) => PropertyListIdentity

/** Edits of one item of the list. */
export interface PropertyListItemActions<Key extends PropertyListKey> {
  /** Replaces the item. */
  update(item: PropertyListItemMap[Key]): void
  /** Changes some of the item's fields. */
  patch(changes: PropertyListPatchFor<Key>): void
  remove(): void
  toggleVisibility(): void
}

type ItemEdits<Key extends PropertyListKey> = {
  [Name in keyof PropertyListItemActions<Key>]: (
    index: number,
    ...args: Parameters<PropertyListItemActions<Key>[Name]>
  ) => void
}

/** Edits of the whole list: those of an item, by its index, plus adding and moving one. */
export interface PropertyListActions<Key extends PropertyListKey> extends ItemEdits<Key> {
  add(item: PropertyListItemMap[Key]): void
  reorder(fromIndex: number, toIndex: number): void
}

export interface PropertyListContext<Key extends PropertyListKey = PropertyListKey> {
  propKey: Key
  items: ComputedRef<PropertyListItemMap[Key][]>
  isMixed: ComputedRef<boolean>
  disabled: ComputedRef<boolean>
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

export interface PropertyListItemSlotProps<Key extends PropertyListKey> {
  item: PropertyListItemMap[Key] | undefined
  index: number
  hidden: boolean
  dragging: boolean
  disabled: boolean
  actions: PropertyListItemActions<Key>
}
