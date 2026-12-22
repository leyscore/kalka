import { nextTick, watch } from 'vue'

import { useViewportKind } from '@kalka/vue'

import { activeTab } from '@/app/tabs'

/**
 * Gives a field of Home the keyboard when Home comes to the front. Not on a phone, whose keyboard
 * would cover the page, nor for someone moving along the tabs, who stays there.
 */
export function useHomeFocus(focus: () => void, wanted: () => boolean = () => true) {
  const { isMobile } = useViewportKind()

  function mayTakeFocus(): boolean {
    if (!wanted() || isMobile.value || activeTab.value?.kind !== 'home') return false
    return !document.activeElement?.closest('[role="tablist"]')
  }

  /** The page that was in front may have had the focus; it falls to the body once that is gone. */
  function isFree(focused: Element | null): boolean {
    return document.activeElement === focused || document.activeElement === document.body
  }

  watch(
    () => activeTab.value?.id,
    async (tabId) => {
      if (!mayTakeFocus()) return
      const focused = document.activeElement
      await nextTick()
      // Whatever took the focus meanwhile, such as a dialog that just opened, keeps it.
      if (activeTab.value?.id === tabId && !isMobile.value && isFree(focused)) focus()
    },
    { immediate: true, flush: 'post' }
  )
}
