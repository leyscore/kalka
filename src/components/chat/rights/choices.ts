import { computed, type Component } from 'vue'
import IconRead from '~icons/hugeicons/eye'
import IconFull from '~icons/hugeicons/flash'
import IconWeb from '~icons/hugeicons/internet'
import IconAuto from '~icons/hugeicons/magic-wand-01'
import IconAsk from '~icons/hugeicons/touch-01'
import IconWebOff from '~icons/hugeicons/wifi-off-01'

import { useAIMessages } from '@kalka/vue'

import type { AgentAccess, WebAccess } from '@/app/settings/preferences/choices'

/** One thing the person can allow, as the menus and Settings show it. */
export interface RightChoice<Value extends string = string> {
  value: Value
  label: string
  hint: string
  icon: Component
}

/** What the agent may do without asking, and online, in the order from least to most. */
export function useRightChoices() {
  const t = useAIMessages()
  const access = computed((): RightChoice<AgentAccess>[] => [
    { value: 'read', label: t.value.accessRead, hint: t.value.accessReadHint, icon: IconRead },
    { value: 'ask', label: t.value.accessAsk, hint: t.value.accessAskHint, icon: IconAsk },
    { value: 'auto', label: t.value.accessAuto, hint: t.value.accessAutoHint, icon: IconAuto },
    { value: 'full', label: t.value.accessFull, hint: t.value.accessFullHint, icon: IconFull }
  ])
  const web = computed((): RightChoice<WebAccess>[] => [
    { value: 'off', label: t.value.webOff, hint: t.value.webOffHint, icon: IconWebOff },
    { value: 'ask', label: t.value.webAsk, hint: t.value.webAskHint, icon: IconAsk },
    { value: 'on', label: t.value.webOn, hint: t.value.webOnHint, icon: IconWeb }
  ])
  return { access, web }
}
