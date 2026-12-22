import { ref } from 'vue'

import { newStrokeGeometry, type SceneNode, type Stroke } from '@kalka/scene-graph'
import { readableForeground } from '@kalka/scene-graph/color'

import { useNodeProps } from '#vue/controls/node-props/use'
import { dashState, setDash, setGap, toggleDash } from '#vue/controls/stroke/dash'
import { createEndPointControls } from '#vue/controls/stroke/end-caps'
import {
  createStrokeGeometryActions,
  createStrokeGeometryState,
  DEFAULT_STROKE
} from '#vue/controls/stroke/geometry'
import {
  BORDER_SIDES,
  borderWeight,
  createStrokeSideActions,
  currentSides,
  SIDE_OPTIONS
} from '#vue/controls/stroke/sides'
import { useEditor } from '#vue/editor/context'
import { useI18n } from '#vue/i18n'

/** The choices of the stroke's menus, named in the current language. */
function strokeChoices(panels: ReturnType<typeof useI18n>['panels']['value']) {
  const shafts = [
    { value: 'NONE' as const, label: panels.strokeCapButt },
    { value: 'ROUND' as const, label: panels.strokeCapRound },
    { value: 'SQUARE' as const, label: panels.strokeCapSquare }
  ]
  const arrows = [
    { value: 'ARROW_LINES' as const, label: panels.strokeCapArrowLines },
    { value: 'ARROW_EQUILATERAL' as const, label: panels.strokeCapArrowEquilateral }
  ]
  return {
    alignOptions: [
      { value: 'INSIDE' as const, label: panels.strokeAlignInside },
      { value: 'CENTER' as const, label: panels.strokeAlignCenter },
      { value: 'OUTSIDE' as const, label: panels.strokeAlignOutside }
    ],
    capOptions: [...shafts, ...arrows],
    endPointOptions: [{ value: 'NONE' as const, label: panels.none }, ...arrows],
    /** The ends of a shaft where no arrow sits, for lines and open paths. */
    shaftCapOptions: shafts,
    joinOptions: [
      { value: 'MITER' as const, label: panels.strokeJoinMiter },
      { value: 'BEVEL' as const, label: panels.strokeJoinBevel },
      { value: 'ROUND' as const, label: panels.strokeJoinRound }
    ]
  }
}

/**
 * Returns stroke-related helpers for property panels.
 *
 * This composable provides alignment and side helpers plus mixed-selection
 * state and undo-aware actions for caps, start and end points, joins, and
 * miter limits.
 */
export function useStrokeControls() {
  const editor = useEditor()
  const { panels } = useI18n()
  const { nodes, merged } = useNodeProps()
  const sideMenuOpen = ref(false)

  function updateAlign(align: Stroke['align'], node: SceneNode | null) {
    if (!node) return
    const strokes = node.strokes.map((stroke) => ({ ...stroke, align }))
    editor.updateNodeWithUndo(node.id, { strokes }, 'Change stroke align')
  }

  return {
    ...strokeChoices(panels.value),
    ...createStrokeGeometryState({ nodes, merged }),
    ...createStrokeGeometryActions(editor, nodes),
    ...createEndPointControls(editor, nodes),
    /**
     * A new stroke for the selection, with the weight and alignment its first node keeps: black,
     * or white on a dark canvas, where black would not show.
     */
    get defaultStroke(): Stroke {
      const first = nodes.value.at(0)
      const color = readableForeground(editor.state.pageColor)
      return { ...DEFAULT_STROKE, color, ...(first && newStrokeGeometry(first)) }
    },
    currentAlign: (node: SceneNode | null) => node?.strokes.at(0)?.align ?? 'CENTER',
    updateAlign,
    dashState,
    toggleDash,
    setDash,
    setGap,
    sideOptions: SIDE_OPTIONS,
    borderSides: BORDER_SIDES,
    sideMenuOpen,
    currentSides,
    borderWeight,
    ...createStrokeSideActions(editor, sideMenuOpen)
  }
}
