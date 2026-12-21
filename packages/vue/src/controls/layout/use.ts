import { computed, ref } from 'vue'

import type { LayoutSizing } from '@kalka/scene-graph'

import { alignCellsFor } from '#vue/controls/layout/alignment'
import { useLayoutEdits } from '#vue/controls/layout/edits'
import { axisSizing, sizingChoices, type LayoutAxis } from '#vue/controls/layout/sizing'
import { trackLabel } from '#vue/controls/layout/tracks'
import { useEditor } from '#vue/editor/context'
import { useSelectedNodeState } from '#vue/editor/selection-state/nodes'
import { useI18n } from '#vue/i18n'

/**
 * Returns layout-related state and actions for the current selection.
 *
 * Use this composable to build auto-layout and grid panels that need sizing,
 * padding, alignment, and track editing behavior.
 */
export function useLayout() {
  const editor = useEditor()
  const { panels } = useI18n()
  const { node } = useSelectedNodeState(editor)

  const mode = computed(() => node.value?.layoutMode)
  const isGrid = computed(() => mode.value === 'GRID')
  const isFlex = computed(() => mode.value === 'HORIZONTAL' || mode.value === 'VERTICAL')
  const isInAutoLayout = computed(() => {
    const parentId = node.value?.parentId
    const parent = parentId ? editor.getNode(parentId) : undefined
    return parent !== undefined && parent.layoutMode !== 'NONE'
  })

  const sizing = (axis: LayoutAxis) => computed(() => axisSizing(editor.graph, node.value, axis))
  // Both sides take the same sizings.
  const sizingOptions = computed(() => {
    const { sizingFixed, sizingHug, sizingFill } = panels.value
    const labels: Record<LayoutSizing, string> = {
      FIXED: sizingFixed,
      HUG: sizingHug,
      FILL: sizingFill
    }
    return sizingChoices(editor.graph, node.value).map((value) => ({ value, label: labels[value] }))
  })
  const trackSizingOptions = computed(() => [
    { value: 'FR' as const, label: panels.value.sizingFillFr },
    { value: 'FIXED' as const, label: panels.value.sizingFixedPx },
    { value: 'AUTO' as const, label: panels.value.auto }
  ])

  const hasSymmetricPadding = computed(() => {
    const layer = node.value
    if (!layer) return true
    return layer.paddingLeft === layer.paddingRight && layer.paddingTop === layer.paddingBottom
  })
  const hasUniformPadding = computed(
    () => hasSymmetricPadding.value && node.value?.paddingTop === node.value?.paddingLeft
  )
  const showIndividualPadding = ref(false)

  return {
    editor,
    node,
    layoutDirection: computed(() => node.value?.layoutDirection ?? 'AUTO'),
    gapAuto: computed(() => node.value?.primaryAxisAlign === 'SPACE_BETWEEN'),
    alignGrid: computed(() => alignCellsFor(mode.value)),
    isInAutoLayout,
    isGrid,
    isFlex,
    widthSizing: sizing('width'),
    heightSizing: sizing('height'),
    widthSizingOptions: sizingOptions,
    heightSizingOptions: sizingOptions,
    trackSizingOptions,
    trackLabel,
    showIndividualPadding,
    hasUniformPadding,
    hasSymmetricPadding,
    toggleIndividualPadding: () => {
      showIndividualPadding.value = !showIndividualPadding.value
    },
    ...useLayoutEdits(editor, node)
  }
}
