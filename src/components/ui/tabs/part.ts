import type { HTMLAttributes } from 'vue'

import { useSlotClasses } from '@/components/ui/styles'
import { tabs } from '@/theme/tabs/tabs'

/** What every tabs component takes to be restyled: classes for its outer part, or any by name. */
export interface TabsPart<Slot extends string> {
  class?: HTMLAttributes['class']
  ui?: Partial<Record<Slot, string>>
}

type TabsSlot = keyof ReturnType<typeof tabs>

/** The classes of one tabs component, whose own `class` goes to its `outer` part. */
export function useTabsPart(outer: TabsSlot, given: () => TabsPart<TabsSlot>) {
  return useSlotClasses(
    tabs,
    () => given().ui,
    () => ({ slot: outer, class: given().class })
  )
}
