import { computed } from 'vue'

import {
  pixelsFromPercent,
  spacingPercent,
  type SceneNode,
  type TextSpacingUnit
} from '@kalka/scene-graph'
import { useEditor } from '@kalka/vue'

/** What a line height or letter spacing field was given: Figma's Auto, or a number and unit. */
export type TypedSpacing = { auto: true } | { auto: false; value: number; unit: TextSpacingUnit }

/**
 * Reads `Auto`, `150%` or `24px` as Figma's spacing fields take them. A bare number is a valid
 * value the field handles itself, so it is not read here.
 */
export function parseTypedSpacing(expression: string): TypedSpacing | null {
  const source = expression.trim().toLowerCase()
  if (source === 'auto') return { auto: true }
  const match = /^(-?(?:\d+(?:\.\d*)?|\.\d+))\s*(%|px)$/.exec(source)
  if (!match) return null
  return { auto: false, value: Number(match[1]), unit: match[2] === '%' ? 'PERCENT' : 'PIXELS' }
}

interface SpacingSource {
  node: () => SceneNode
  /** Whether the field shows a percentage of the font size rather than pixels. */
  percent: () => boolean
  pixels: () => number
}

/** A spacing as its field shows it. The layer always keeps pixels, whatever the unit. */
export function useShownSpacing({ node, percent, pixels }: SpacingSource) {
  return {
    suffix: computed(() => (percent() ? '%' : 'px')),
    shown: computed(() => (percent() ? spacingPercent(pixels(), node().fontSize) : pixels())),
    toPixels: (value: number) => (percent() ? pixelsFromPercent(value, node().fontSize) : value)
  }
}

/** The pixels a typed value with a unit stands for on this layer. */
export function typedPixels(typed: { value: number; unit: TextSpacingUnit }, node: SceneNode) {
  return typed.unit === 'PERCENT' ? pixelsFromPercent(typed.value, node.fontSize) : typed.value
}

export type ApplySpacing = (changes: Partial<SceneNode>, label: string) => void

/** Writes a unit or mode change in one undo step, on the layer unless its owner writes it. */
export function useSpacingEdit(node: () => SceneNode, owner: () => ApplySpacing | undefined) {
  const editor = useEditor()
  const applyToLayer: ApplySpacing = (changes, label) =>
    editor.updateNodeWithUndo(node().id, changes, label)
  return {
    editor,
    write: ((changes, label) => (owner() ?? applyToLayer)(changes, label)) as ApplySpacing
  }
}
