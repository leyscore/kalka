import { useEventListener } from '@vueuse/core'
import { computed, type MaybeRefOrGetter } from 'vue'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'

import { follow, followedLabel, presenceOf } from './registry'

/**
 * Following, as a canvas pane shows it in `area`: whom its view follows, and the wheel that takes
 * the view back. Clicks and zooming leave following on, so the person can work beside an agent.
 */
export function useFollowView(area: MaybeRefOrGetter<HTMLElement | null>) {
  // Components get a proxy that forwards to the active tab; presence is kept by the tab's store.
  const activeStore = useActiveEditorStoreRef()

  function stop() {
    const store = activeStore.value
    if (store && presenceOf(store).following.value) follow(store, null)
  }

  useEventListener(
    area,
    'wheel',
    ({ ctrlKey, metaKey }: WheelEvent) => {
      const zooms = ctrlKey || metaKey
      if (!zooms) stop()
    },
    { capture: true, passive: true }
  )

  return {
    label: computed(() => activeStore.value && followedLabel(activeStore.value)),
    stop
  }
}
