import { useTimeoutFn } from '@vueuse/core'

import { useEditorStore } from '@/app/editor/active-store'
import { ACTION_TOAST_DURATION } from '@/constants'

/** Names the action just taken from the phone toolbar, briefly, over the canvas. */
export function useActionToast() {
  const store = useEditorStore()
  const hide = useTimeoutFn(
    () => {
      store.state.actionToast = null
    },
    ACTION_TOAST_DURATION,
    { immediate: false }
  )
  return {
    showActionToast(label: string) {
      store.state.actionToast = label
      hide.start()
    }
  }
}
