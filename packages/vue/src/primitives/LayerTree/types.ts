import type { ComputedRef, Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'

/** What the panel shows of a layer. */
export interface LayerNode {
  id: string
  name: string
  type: string
  layoutMode: string
  visible: boolean
  locked: boolean
  /** Whether the layer is a slot frame holding a slot property's content. */
  slot?: boolean
  /** Whether the layer is an icon from a set, which keeps its name to be swapped or exported. */
  icon?: boolean
  /** Whether the layer masks the layers above it. */
  mask?: boolean
  /** The layers inside, front to back. */
  children?: LayerNode[]
}

/** A layer in the open part of the tree, 1 being the level of the page's own layers. */
export interface LayerRow {
  node: LayerNode
  level: number
  hasChildren: boolean
}

/** What the keys held during a click ask for. */
export interface LayerSelectionMode {
  /** Adds the layer, or takes it away when it is selected. */
  additive: boolean
  /** Selects every row from the last one clicked. */
  range: boolean
}

export interface LayerTreeVirtualizer {
  scrollToIndex: (index: number, options?: { align?: 'auto' | 'center' | 'end' | 'start' }) => void
}

/** Where a dragged layer would go: in front of the row, behind it, or inside it. */
export interface LayerDragInstruction {
  type: 'reorder-above' | 'reorder-below' | 'make-child'
}

/** The row an element stands for, as a drag needs it. */
export interface LayerDragItem {
  id: string
  level: number
  hasChildren: boolean
  parentId: string | null
}

export interface LayerTreeEmits {
  (event: 'select', id: string, additive: boolean): void
  (event: 'toggleExpand' | 'toggleVisibility' | 'toggleLock', id: string): void
  (event: 'rename', id: string, name: string): void
}

/** The tree's rows and which of them are open. */
export interface LayerTreeRows {
  items: Ref<LayerNode[]>
  /** The ids of the open rows. */
  expanded: Ref<string[]>
  visibleRows: ComputedRef<LayerRow[]>
  /** Goes up each time the rows are listed again. */
  treeVersion: Ref<number>
}

/** What the root's slot can do; a click tells which keys were held, a boolean only "add". */
export interface LayerTreeActions {
  select: (id: string, selection: boolean | LayerSelectionMode) => void
  toggleExpand: (id: string) => void
  setFocused: (focused: boolean) => void
  setVirtualizer: (virtualizer: LayerTreeVirtualizer) => void
}

export interface LayerTreeContext extends LayerTreeRows, LayerTreeActions {
  editor: Editor
  selectedIds: ComputedRef<Set<string>>
  focused: Ref<boolean>
  indentPerLevel: number
  /** The layer being dragged, and the row it is over with what dropping it there does. */
  draggingId: Ref<string | null>
  instruction: Ref<LayerDragInstruction | null>
  instructionTargetId: Ref<string | null>
  setupDrag: (el: Ref<HTMLElement | null>, item: () => LayerDragItem) => void
  toggleVisibility: (id: string) => void
  toggleLock: (id: string) => void
  rename: (id: string, name: string) => void
  setRowRef: (id: string, el: HTMLElement | null) => void
}
