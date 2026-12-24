import { useTimeoutFn } from '@vueuse/core'

import { useEditorStore } from '@/app/editor/active-store'
import { ACTION_TOAST_DURATION } from '@/constants'

/** Names the action just taken from the phone toolbar, briefly, over the canvas. */
export function useActionToast() {
  const { state } = useEditorStore()
  const clear = () => {
    state.actionToast = null
  }
  const { start: clearLater } = useTimeoutFn(clear, ACTION_TOAST_DURATION, { immediate: false })
  return (label: string) => {
    state.actionToast = label
    clearLater()
  }
}
