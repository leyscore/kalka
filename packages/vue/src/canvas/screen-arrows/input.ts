import { onScopeDispose, ref } from 'vue'

import type { Editor } from '@kalka/core/editor'
import type { ScreenArrow } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import { createMeasureText } from '#vue/canvas/svg-overlay/text'
import type { CanvasPress, HitTestFns } from '#vue/shared/input/select'
import type { DragScreenArrow, DragState } from '#vue/shared/input/types'

import { arrowLabelAt, arrowLineAt } from './hit'
import { placeScreenArrows, type PlacedArrow } from './place'

/** The label of an arrow being typed, over the middle of the arrow. */
export interface ArrowLabelEdit {
  arrowId: string
  value: string
  /** The middle of the field, on the canvas. */
  at: Vector
}

interface ScreenArrowInputOptions {
  editor: Editor
  hitFns: HitTestFns
  setDrag: (drag: DragState) => void
}

/**
 * What the pointer does with the arrows between screens: the Link screens tool drags one from a
 * screen to another, and with it or the Select tool a click picks an arrow and a double-click
 * edits its label.
 */
export function createScreenArrowInput({ editor, hitFns, setDrag }: ScreenArrowInputOptions) {
  const edit = ref<ArrowLabelEdit | null>(null)

  function placed(): PlacedArrow[] {
    const { graph, state } = editor
    const isDrawn = state.showScreenArrows !== false && !state.play
    if (!isDrawn) return []
    // The label's font may have loaded since the last press, so widths are measured each time.
    return placeScreenArrows(
      { graph, view: state, measureText: createMeasureText() },
      state.currentPageId
    )
  }

  /**
   * The arrow a press at a point takes. With the Select tool, a line over a layer leaves the press
   * to the layer.
   */
  function arrowAt({ sx, sy, cx, cy }: CanvasPress): PlacedArrow | undefined {
    const { activeTool, viewOnly, editingTextId, nodeEditState } = editor.state
    if (viewOnly || editingTextId || nodeEditState) return undefined
    if (activeTool !== 'SELECT' && activeTool !== 'CONNECT') return undefined
    const arrows = placed()
    const at = { x: sx, y: sy }
    const labelled = arrowLabelAt(arrows, at)
    if (labelled) return labelled
    const crossed = arrowLineAt(arrows, at)
    const isOverLayer = activeTool === 'SELECT' && hitFns.hitTestInScope(cx, cy, false) !== null
    return isOverLayer ? undefined : crossed
  }

  function startEdit(arrow: ScreenArrow) {
    const shown = placed().find((candidate) => candidate.arrow.id === arrow.id)
    if (!shown) return
    const at = editor.screenToCanvas(shown.labelAt.x, shown.labelAt.y)
    edit.value = { arrowId: arrow.id, value: arrow.label ?? '', at }
  }

  function commit() {
    const typed = edit.value
    edit.value = null
    if (typed) editor.setScreenArrowLabel(typed.arrowId, typed.value)
  }

  function follow({ sourceId }: DragScreenArrow, x: number, y: number) {
    const under = editor.linkableScreenAt(x, y)
    editor.setScreenArrowDrag({ sourceId, x, y, targetId: under === sourceId ? null : under })
  }

  const unpick = () => editor.pickScreenArrow(null)
  const stops = [
    editor.onEditorEvent('selection:changed', (ids) => {
      if (ids.length > 0) unpick()
    }),
    editor.onEditorEvent('page:changed', unpick),
    editor.onEditorEvent('graph:replaced', unpick),
    editor.onEditorEvent('tool:changed', (tool) => {
      unpick()
      // The tool would draw arrows that nobody sees.
      if (tool === 'CONNECT') editor.state.showScreenArrows = true
    })
  ]
  onScopeDispose(() => {
    for (const stop of stops) stop()
  })

  return {
    edit,
    /** Picks the arrow under a press, or lets go of the one picked; whether there is one. */
    press(at: CanvasPress): boolean {
      const under = arrowAt(at)
      editor.pickScreenArrow(under?.arrow.id ?? null)
      return under !== undefined
    },
    /** Starts an arrow from the screen under a press of the tool. */
    startDrag({ cx, cy }: CanvasPress) {
      const sourceId = editor.linkableScreenAt(cx, cy)
      if (sourceId) setDrag({ type: 'screen-arrow', sourceId })
    },
    follow,
    /** Links the two screens, and asks what the arrow stands for. */
    release({ sourceId }: DragScreenArrow) {
      const targetId = editor.state.screenArrowDrag?.targetId
      editor.setScreenArrowDrag(null)
      const arrow = targetId ? editor.linkScreens({ from: sourceId, to: targetId }) : null
      if (!arrow) return
      editor.pickScreenArrow(arrow.id)
      startEdit(arrow)
    },
    cancelDrag: () => editor.setScreenArrowDrag(null),
    /** Shows what a press would take: an arrow, or the screen that one would leave. */
    hover: (at: CanvasPress): string | null => {
      if (editor.state.activeTool !== 'CONNECT') return null
      const isOverArrow = arrowAt(at) !== undefined
      editor.setHoveredNode(isOverArrow ? null : editor.linkableScreenAt(at.cx, at.cy))
      return isOverArrow ? 'pointer' : null
    },
    /** Edits the label of the arrow under a double-click; whether there is one. */
    open(at: CanvasPress): boolean {
      const under = arrowAt(at)
      if (under) startEdit(under.arrow)
      return under !== undefined
    },
    update: (value: string) => {
      if (edit.value) edit.value.value = value
    },
    commit,
    cancel: () => {
      edit.value = null
    }
  }
}

export type ScreenArrowInput = ReturnType<typeof createScreenArrowInput>
