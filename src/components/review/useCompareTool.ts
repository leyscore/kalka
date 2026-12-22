import { computed } from 'vue'

import { useReviewMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import {
  closeCompare,
  compareStateOf,
  openCompare,
  referenceFrames
} from '@/app/review/compare/state'
import { toast } from '@/app/shell/ui'

/** Comparing the selected frame with the project's reference, when it has one, or its neighbour. */
export function useCompareTool() {
  const store = useEditorStore()
  const texts = useReviewMessages()
  const active = computed(() => compareStateOf(store).value !== null)
  const label = computed(() => {
    void store.state.sceneVersion
    return referenceFrames(store.graph).length > 0
      ? texts.value.compareToReference
      : texts.value.compare
  })

  function toggle() {
    if (active.value) {
      closeCompare(store)
      return
    }
    const opened = openCompare(store)
    if (opened === 'select') toast.info(texts.value.selectToCompare)
    else if (opened === 'alone') toast.info(texts.value.nothingToCompare)
  }

  return { active, label, toggle }
}
