import { computed } from 'vue'

import type { Editor } from '@kalka/core/editor'
import { FONT_WEIGHT_NAMES } from '@kalka/core/text'
import { sharedListType, textListLines, type SceneNode } from '@kalka/scene-graph'

import { useSelectedNodeState } from '#vue/editor/selection-state/nodes'
import { useNodeFontStatus } from '#vue/shared/font-status/use'

/** Weights from this one up read as bold on the panel's B button. */
export const BOLD = 700
const REGULAR = 400

export const TYPOGRAPHY_WEIGHTS = Object.entries(FONT_WEIGHT_NAMES).map(([weight, label]) => ({
  value: Number(weight),
  label
}))

/** Each mark of the formatting buttons, and whether a layer has it. */
const MARKS: Record<string, (layer: SceneNode) => boolean> = {
  bold: (layer) => layer.fontWeight >= BOLD,
  italic: (layer) => layer.italic,
  underline: (layer) => layer.textDecoration === 'UNDERLINE',
  strikethrough: (layer) => layer.textDecoration === 'STRIKETHROUGH'
}

/** What the panel shows of the selected text layer. */
export function createTypographyState(editor: Editor) {
  // The shared copy of the selected layer, kept up to date field by field: a keystroke or a
  // resize changes only the fields the panel does not read, so the panel does not re-render.
  const { node } = useSelectedNodeState(editor)
  const fontWeight = computed(() => node.value?.fontWeight ?? REGULAR)

  return {
    node,
    fontWeight,
    fontFamily: computed(() => node.value?.fontFamily ?? ''),
    fontSize: computed(() => node.value?.fontSize ?? 16),
    currentWeightLabel: computed(
      () => FONT_WEIGHT_NAMES[fontWeight.value] ?? FONT_WEIGHT_NAMES[REGULAR]
    ),
    activeFormatting: computed(() => {
      const layer = node.value
      return layer ? Object.keys(MARKS).filter((mark) => MARKS[mark](layer)) : []
    }),
    /** The list every paragraph of the layer is in, or null when they differ. */
    listType: computed(() => {
      if (!node.value) return null
      const lines = textListLines(node.value)
      return sharedListType(lines, [...lines.keys()])
    }),
    ...useNodeFontStatus(() => node.value)
  }
}
