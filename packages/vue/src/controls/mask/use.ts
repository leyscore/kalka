import { computed } from 'vue'

import type { MaskType } from '@kalka/scene-graph'

import { useSelectionState } from '#vue/editor/selection-state/use'

/** How the selected mask hides the layers above it: by its transparency or its brightness. */
export function useMask() {
  const { editor, selectedNode } = useSelectionState()
  const mask = computed(() => (selectedNode.value?.isMask ? selectedNode.value : null))

  return {
    active: computed(() => mask.value !== null),
    maskType: computed(() => selectedNode.value?.maskType ?? 'ALPHA'),
    setMaskType: (maskType: MaskType) => {
      if (mask.value && mask.value.maskType !== maskType)
        editor.updateNodeWithUndo(mask.value.id, { maskType }, 'Change mask type')
    }
  }
}
