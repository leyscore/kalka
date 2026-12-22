import { computed, getCurrentInstance, onDeactivated, ref, watch, type Ref } from 'vue'

import { useRetainedActivity } from './context'

/**
 * A popup of a panel that can be put away: it closes, and gives up what it was doing, before its
 * panel rests, so nothing of it stays on screen. `portalActive` says when it may be drawn.
 */
export function useRetainedPopup(open: Ref<boolean> = ref(false), cancel?: () => void) {
  const isShown = useRetainedActivity()
  const portalActive = computed(() => isShown === undefined || isShown.value)

  const close = () => {
    if (open.value) cancel?.()
    open.value = false
  }
  // At once rather than with the next render, which may come after the panel is gone.
  watch(portalActive, (isActive) => isActive || close(), { immediate: true, flush: 'sync' })
  if (getCurrentInstance()) onDeactivated(close)

  return { open, portalActive }
}
