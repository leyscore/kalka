import type { ComputedRef, Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

/** The fields a row takes from its layer as they are. */
type LayerFields = Pick<SceneNode, 'id' | 'name' | 'type' | 'layoutMode' | 'visible' | 'locked'>

/**
 * What else a layer can be, beside its type: a slot frame holding a slot property's content, an
 * icon from a set, which keeps its name to be swapped or exported, or a mask of the layers above.
 */
type LayerRole = 'slot' | 'icon' | 'mask'

/** What the panel shows of a layer. */
export interface LayerNode extends LayerFields, Partial<Record<LayerRole, boolean>> {
  /** The layers inside, front to back. */
  children?: LayerNode[]
}

/** A layer in the open part of the tree, 1 being the level of the page's own layers. */
export interface LayerRow {
  level: number
  node: LayerNode
  /** Whether it can be opened. */
  hasChildren: boolean
}

/**
 * What the keys held during a click ask for: `additive` adds the layer, or takes it away when it
 * is selected, and `range` selects every row from the last one clicked.
 */
export type LayerSelectionMode = Record<'additive' | 'range', boolean>

/** The part of a list virtualizer the tree uses, to bring a selected row into view. */
export type LayerTreeVirtualizer = {
  scrollToIndex: (row: number, how?: { align?: 'start' | 'center' | 'end' | 'auto' }) => void
}

/** Where a dragged layer would go: in front of the row, behind it, or inside it. */
export type LayerDragInstruction = { type: 'reorder-above' | 'reorder-below' | 'make-child' }

/** The row an element stands for, as a drag needs it. */
export interface LayerDragItem extends Omit<LayerRow, 'node'> {
  id: string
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
  /** Tells the tree that the keyboard is in it, or has left it. */
  setFocused(focused: boolean): void
  select(id: string, keys: boolean | LayerSelectionMode): void
  toggleExpand(id: string): void
  setVirtualizer(virtualizer: LayerTreeVirtualizer): void
}

/** The drag under way: what moves, and the row it is over with what a drop there does. */
export interface LayerTreeDrag {
  /** The layers that move: the selection when the dragged row is in it, else that row's. */
  movingIds: Ref<ReadonlySet<string>>
  /** The layer whose row is dragged. */
  draggingId: Ref<string | null>
  instructionTargetId: Ref<string | null>
  instruction: Ref<LayerDragInstruction | null>
}

/** Edits of one layer from its row, each reported by the root. */
interface LayerRowEdits {
  rename(id: string, name: string): void
  toggleLock(id: string): void
  toggleVisibility(id: string): void
}

export interface LayerTreeContext
  extends LayerTreeRows, LayerTreeActions, LayerTreeDrag, LayerRowEdits {
  editor: Editor
  /** How far each level is set in, in pixels. */
  indentPerLevel: number
  focused: Ref<boolean>
  selectedIds: ComputedRef<Set<string>>
  /** Says which element shows a layer, to scroll to it, or that none does any more. */
  setRowRef(id: string, element: HTMLElement | null): void
  /** Lets the element of a row be dragged, and take what is dropped on it. */
  setupDrag(element: Ref<HTMLElement | null>, row: () => LayerDragItem): void
}
