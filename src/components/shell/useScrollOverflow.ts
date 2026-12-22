import { useMutationObserver, useResizeObserver, useScroll } from '@vueuse/core'
import { computed, ref, type ShallowRef } from 'vue'

import { animationsEnabled } from '@/app/shell/motion'

/**
 * Tells which ends of a horizontally scrolling row hide content, for an edge fade and a chevron
 * that scrolls toward the hidden side. The row's content is watched as well as its box, sizes and
 * items alike: another language, or a tab opened while the row overflows, resizes no box.
 */
export function useScrollOverflow(row: Readonly<ShallowRef<HTMLElement | null>>) {
  const scroll = useScroll(row)
  /** Compares widths only, so it stays true at both ends of the scroll. */
  const overflowing = ref(false)
  const overflowEnd = computed(() => !scroll.arrivedState.right)

  function measure() {
    scroll.measure()
    const { scrollWidth = 0, clientWidth = 0 } = row.value ?? {}
    overflowing.value = scrollWidth > clientWidth
  }

  const content = computed(() => row.value?.querySelector<HTMLElement>(':scope > *'))
  useResizeObserver([row, content], measure)
  useMutationObserver(content, measure, { childList: true })

  /**
   * One button does both: it moves on by the visible width, and at the end it goes back to the
   * start.
   */
  function scrollTowardHidden() {
    const element = row.value
    element?.scrollBy({
      left: overflowEnd.value ? element.clientWidth : -element.scrollWidth,
      behavior: animationsEnabled.value ? 'smooth' : 'auto'
    })
  }

  return {
    overflowing,
    overflowStart: computed(() => !scroll.arrivedState.left),
    overflowEnd,
    scrollTowardHidden
  }
}
