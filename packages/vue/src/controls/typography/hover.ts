import type { ComputedRef } from 'vue'

import type { Editor } from '@kalka/core/editor'
import { weightToStyle } from '@kalka/core/text'
import type { SceneNode } from '@kalka/scene-graph'

import { useHoverPreview } from '#vue/controls/node-preview/hover'

interface TextHoverOptions {
  editor: Editor
  node: ComputedRef<SceneNode | null>
  loadFace: (family: string, style: string) => Promise<void>
  /** The style name of the layer's weight, to load a hovered family in. */
  currentWeightLabel: ComputedRef<string>
}

/**
 * Shows text settings on the selected layer while they are hovered in a list. Every preview takes
 * `null` when the pointer leaves, which gives the layer back its own values.
 */
export function createTextHover({ currentWeightLabel, editor, loadFace, node }: TextHoverOptions) {
  const show = useHoverPreview(editor, 'Preview text')
  /** Counts hovers, so a font that loads after the pointer moved on is not shown. */
  let hover = 0

  function previewText(changes: Partial<SceneNode> | null) {
    hover++
    show(node.value ? [node.value.id] : [], changes)
  }

  return {
    previewText,
    /** Ends any preview, so a choice starts from the document's own value. */
    endPreview: () => previewText(null),
    /**
     * Shows a family at once, in a fallback face while its own loads: a preview that waited for a
     * web font to download would come seconds after the pointer moved on.
     */
    previewFamily(family: string | null) {
      const known = family !== null && node.value !== null
      previewText(known ? { fontFamily: family } : null)
      if (known) void loadFace(family, currentWeightLabel.value)
    },
    /** Shows a weight once its face has loaded, if it is still the one hovered. */
    async previewWeight(weight: number | null) {
      const layer = node.value
      if (weight === null || !layer) return previewText(null)
      const current = ++hover
      await loadFace(layer.fontFamily, weightToStyle(weight))
      if (current === hover) show([layer.id], { fontWeight: weight })
    }
  }
}
