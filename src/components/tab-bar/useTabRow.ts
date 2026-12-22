import { nextTick, onBeforeUnmount, onMounted, watch, type ShallowRef } from 'vue'

import { animationsEnabled } from '@/app/shell/motion'
import { activeTabId } from '@/app/tabs'
import { leaveTabRow, takeTabRowHandoff } from '@/app/tabs/placement'
import { useScrollOverflow } from '@/components/shell/useScrollOverflow'

const NEAREST = { block: 'nearest', inline: 'nearest' } as const

/**
 * Scrolls the row of tabs. The tab in front comes into view when it opens, when another one is
 * chosen, and when the row starts or stops overflowing, since the chevron that appears then
 * narrows it; scrolling alone never moves the row back. A `handedOver` row, rebuilt with each
 * design, takes up where the one before it stood: its scroll, and the keyboard on its tab.
 */
export function useTabRow(
  row: Readonly<ShallowRef<HTMLElement | null>>,
  { handedOver }: { handedOver: boolean }
) {
  const overflow = useScrollOverflow(row)

  async function revealActiveTab(): Promise<void> {
    // A new design is in front a tick before its tab joins the row.
    await nextTick()
    const item = row.value?.querySelector('[data-slot="tab-item"][data-active]')
    item?.scrollIntoView({ ...NEAREST, behavior: animationsEnabled.value ? 'smooth' : 'auto' })
  }
  watch([activeTabId, overflow.overflowing], revealActiveTab, { flush: 'post' })

  if (handedOver) {
    onMounted(() => {
      const left = takeTabRowHandoff()
      if (!row.value || !left) return
      row.value.scrollLeft = left.scrollLeft
      const tab = row.value.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
      if (left.focused) tab?.focus({ preventScroll: true })
      tab?.scrollIntoView(NEAREST)
    })
    onBeforeUnmount(() => {
      if (!row.value) return
      const { scrollLeft } = row.value
      leaveTabRow({ scrollLeft, focused: row.value.contains(document.activeElement) })
    })
  }

  return overflow
}
