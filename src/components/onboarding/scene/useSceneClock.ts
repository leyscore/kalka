import { useRafFn } from '@vueuse/core'
import { ref, watch, type Ref } from 'vue'

import { animationsEnabled } from '@/app/shell/motion'

/**
 * Milliseconds since `key` last changed, looping every `loop` ms, for the welcome's illustration
 * to play its story to. Without animations it stays on `still`, the story's telling frame.
 */
export function useSceneClock(key: Ref<string>, loop: Ref<number>, still: Ref<number>) {
  const time = ref(animationsEnabled.value ? 0 : still.value)
  let start = performance.now()
  watch(key, () => {
    start = performance.now()
    time.value = animationsEnabled.value ? 0 : still.value
  })
  useRafFn(() => {
    if (!animationsEnabled.value) {
      time.value = still.value
      return
    }
    // A tenth of a second is fine enough for text, calls and bars, and spares re-renders.
    const next = Math.floor(((performance.now() - start) % loop.value) / 100) * 100
    if (next !== time.value) time.value = next
  })
  return time
}
