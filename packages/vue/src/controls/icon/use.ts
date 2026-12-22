import { watchImmediate } from '@vueuse/core'
import { computed, ref } from 'vue'

import { iconColor } from '@kalka/core/icons'
import { isIconModified, readIcon } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import { iconPrefix } from '#vue/controls/icon/catalogue'
import { useUndoBatch } from '#vue/controls/undo-batch/use'
import { useSelectionState } from '#vue/editor/selection-state/use'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

/** The selected icon: which one it is, its color, and the edits that keep it an icon. */
export function useIcon() {
  const { editor, selectedNode } = useSelectionState()
  const picking = useUndoBatch(editor.undo, editor.beginInteractiveEdit)
  let isPickerOpen = false

  const name = useSceneComputed(() =>
    selectedNode.value ? (readIcon(selectedNode.value)?.name ?? null) : null
  )
  const frameId = computed(() => (name.value ? (selectedNode.value?.id ?? null) : null))

  const preview = ref<string | null>(null)
  const setName = ref<string | null>(null)
  watchImmediate(name, async (icon) => {
    // Cleared first: the drawing of the last icon must not stand for this one meanwhile.
    preview.value = null
    setName.value = null
    if (!icon) return
    const { iconProvider } = editor
    const [drawings, sets] = await Promise.all([
      iconProvider.previews([icon]).catch(() => null),
      iconProvider.collections().catch(() => [])
    ])
    if (name.value !== icon) return
    preview.value = drawings?.get(icon) ?? null
    setName.value = sets.find(({ prefix }) => prefix === iconPrefix(icon))?.name ?? null
  })

  /** Ends the color being picked, so that another edit is an undo step of its own. */
  function ownStep(): string | null {
    if (frameId.value) picking.flush()
    return frameId.value
  }

  return {
    /** The icon's layer, by which to tell whether it is still the one that was asked about. */
    frameId,
    name,
    /** Its SVG markup, and the name of its set such as Lucide, once they are loaded. */
    preview,
    setName,
    /** The color it is tinted with; null for an icon that has colors of its own. */
    color: useSceneComputed(() =>
      selectedNode.value && name.value ? iconColor(editor.graph, selectedNode.value) : null
    ),
    /** Whether its paths were edited by hand, which a swap or a reset would lose. */
    modified: useSceneComputed(() => {
      const layer = frameId.value ? editor.graph.getNode(frameId.value) : undefined
      return layer !== undefined && isIconModified(editor.graph, layer)
    }),

    swap: async (next: string) => {
      if (next === name.value) return
      const id = ownStep()
      if (id) await editor.swapIconGlyph(id, next)
    },
    /** Draws it again as its set has it. */
    reset: async () => {
      const id = ownStep()
      if (id) await editor.resetIcon(id)
    },
    /** Turns it into plain paths. */
    detach: () => {
      const id = ownStep()
      if (id) editor.detachIcon(id)
    },

    setColor: (color: Color) => {
      const id = frameId.value
      if (!id) return
      // The picker sends every color of a drag, which are one step until it closes.
      if (isPickerOpen) picking.ensure(`icon-color:${id}`, 'Change icon color')
      editor.setIconColor(id, color)
    },
    setColorPicking: (open: boolean) => {
      isPickerOpen = open
      if (!open) picking.flush()
    }
  }
}
