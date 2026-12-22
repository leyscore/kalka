import type { Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

export const BORDER_SIDES = ['top', 'right', 'bottom', 'left'] as const

export type BorderSide = (typeof BORDER_SIDES)[number]
export type StrokeSides = 'ALL' | 'TOP' | 'BOTTOM' | 'LEFT' | 'RIGHT' | 'CUSTOM'

export const SIDE_OPTIONS: { value: StrokeSides; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'TOP', label: 'Top' },
  { value: 'BOTTOM', label: 'Bottom' },
  { value: 'LEFT', label: 'Left' },
  { value: 'RIGHT', label: 'Right' },
  { value: 'CUSTOM', label: 'Custom' }
]

/** Where a layer keeps the weight of each side. */
const WEIGHT_FIELD = {
  top: 'borderTopWeight',
  right: 'borderRightWeight',
  bottom: 'borderBottomWeight',
  left: 'borderLeftWeight'
} as const satisfies Record<BorderSide, keyof SceneNode>

const SIDE_NAME = { top: 'TOP', right: 'RIGHT', bottom: 'BOTTOM', left: 'LEFT' } as const

export function borderWeight(node: SceneNode | null, side: BorderSide): number {
  return node?.[WEIGHT_FIELD[side]] ?? 0
}

/** The fields that give each side the weight `weight` returns for it. */
function sideWeights(weight: (side: BorderSide) => number): Partial<SceneNode> {
  return Object.fromEntries(BORDER_SIDES.map((side) => [WEIGHT_FIELD[side], weight(side)]))
}

export function currentSides(node: SceneNode | null): StrokeSides {
  if (!node?.independentStrokeWeights) return 'ALL'
  const drawn = BORDER_SIDES.filter((side) => borderWeight(node, side) > 0)
  if (drawn.length === 1) return SIDE_NAME[drawn[0]]
  const weights = new Set(drawn.map((side) => borderWeight(node, side)))
  return drawn.length === BORDER_SIDES.length && weights.size === 1 ? 'ALL' : 'CUSTOM'
}

/** Which sides of a layer its stroke draws, and how thick each of them is. */
export function createStrokeSideActions(editor: Editor, sideMenuOpen: Ref<boolean>) {
  function sidesChange(sides: StrokeSides, node: SceneNode): [string, Partial<SceneNode>] {
    if (sides === 'ALL')
      return ['Stroke all sides', { independentStrokeWeights: false, ...sideWeights(() => 0) }]
    const uniform = node.strokes.at(0)?.weight ?? 1
    if (sides === 'CUSTOM') {
      // Sides that were already apart keep their weights.
      const keep = node.independentStrokeWeights
      const weights = sideWeights((side) => (keep ? borderWeight(node, side) : uniform))
      return ['Custom stroke sides', { independentStrokeWeights: true, ...weights }]
    }
    const weights = sideWeights((side) => (SIDE_NAME[side] === sides ? uniform : 0))
    return [`Stroke ${sides.toLowerCase()} only`, { independentStrokeWeights: true, ...weights }]
  }

  return {
    selectSide(sides: StrokeSides, node: SceneNode | null) {
      if (!node) return
      const [label, changes] = sidesChange(sides, node)
      editor.updateNodeWithUndo(node.id, changes, label)
      sideMenuOpen.value = false
    },
    updateBorderWeight(side: BorderSide, weight: number, node: SceneNode | null) {
      if (node)
        editor.updateNodeWithUndo(node.id, { [WEIGHT_FIELD[side]]: weight }, 'Change stroke weight')
    }
  }
}
