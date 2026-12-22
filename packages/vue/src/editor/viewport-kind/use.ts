import { useBreakpoints } from '@vueuse/core'
import { computed } from 'vue'

const breakpoints = useBreakpoints({ mobile: 768 })

/** Whether the window is as narrow as a phone, where the editor has its own layout. */
export function useViewportKind() {
  const isMobile = breakpoints.smaller('mobile')
  return { isMobile, isDesktop: computed(() => !isMobile.value) }
}
