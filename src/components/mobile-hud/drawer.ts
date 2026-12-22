import { useElementSize, useWindowSize } from '@vueuse/core'
import type { PanInfo } from 'motion-v'
import { computed, ref, type Ref } from 'vue'

import { useEditorStore } from '@/app/editor/active-store'
import type { AppEditorState } from '@/app/editor/session/types'

/** Where the drawer comes to rest, from the lowest up. */
const STOPS = ['closed', 'half', 'full'] as const
type Stop = (typeof STOPS)[number]

export type DrawerTab = AppEditorState['panelMode'] | 'code' | 'ai'

const HALF_OPEN = 3 / 7
/** The drawer opens up to the phone's top controls: two rows of 32 px, their gap and margins. */
const TOP_CONTROLS = 12 + 32 + 6 + 32 + 12
/** The header's height until it is measured. */
const HEADER = 56
/** How far (px) or how fast (px/s) a finger moves for the drawer to go on to the next stop. */
const SWIPE = { distance: 30, speed: 500 }

/** 1 for a swipe up, -1 for one down, 0 for a drag that goes back where it started. */
function swipe({ offset, velocity }: PanInfo): -1 | 0 | 1 {
  if (offset.y < -SWIPE.distance || velocity.y < -SWIPE.speed) return 1
  if (offset.y > SWIPE.distance || velocity.y > SWIPE.speed) return -1
  return 0
}

/** The phone's bottom drawer: its tab, its height, and how dragging it moves between stops. */
export function useMobileDrawer(header: Ref<HTMLElement | null>) {
  const store = useEditorStore()
  const { height: headerHeight } = useElementSize(header, { width: 0, height: HEADER })
  const { height: windowHeight } = useWindowSize()

  function heightAt(stop: Stop): number {
    if (stop === 'closed') return headerHeight.value
    if (stop === 'half') return Math.round(windowHeight.value * HALF_OPEN)
    return windowHeight.value - TOP_CONTROLS
  }

  const height = ref(heightAt(store.state.mobileDrawerSnap))
  function settle(stop: Stop) {
    store.state.mobileDrawerSnap = stop
    height.value = heightAt(stop)
  }

  const tab = computed((): DrawerTab =>
    store.state.activeRibbonTab === 'panels' ? store.state.panelMode : store.state.activeRibbonTab
  )

  /** Shows a tab, opening the drawer if needed; pressing the one in view closes it. */
  function toggle(next: DrawerTab) {
    const closed = store.state.mobileDrawerSnap === 'closed'
    if (next === tab.value && !closed) {
      settle('closed')
      return
    }
    if (next === 'code' || next === 'ai') {
      store.state.activeRibbonTab = next
    } else {
      store.state.activeRibbonTab = 'panels'
      store.state.panelMode = next
    }
    if (closed) settle('half')
  }

  return {
    height,
    tab,
    toggle,
    isOpen: computed(() => store.state.mobileDrawerSnap !== 'closed'),
    drag(_event: PointerEvent, { offset }: PanInfo) {
      const pulled = heightAt(store.state.mobileDrawerSnap) - offset.y
      height.value = Math.max(heightAt('closed'), Math.min(heightAt('full'), pulled))
    },
    release(_event: PointerEvent, pan: PanInfo) {
      const from = STOPS.indexOf(store.state.mobileDrawerSnap)
      settle(STOPS[from + swipe(pan)] ?? store.state.mobileDrawerSnap)
    }
  }
}
