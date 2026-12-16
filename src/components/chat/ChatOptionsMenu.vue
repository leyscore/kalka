<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { runTimeLimit } from '@/app/ai/chat/progress/time-limit'
import { RUN_TIME_LIMITS, type RunTimeLimit } from '@/app/settings/preferences/store'
import IconButton from '@/components/ui/button/IconButton.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'

/** The chat's gear: how long a reply may run, then the way to every other AI setting. */
const emit = defineEmits<{ settings: [] }>()
const { ai } = useI18n()
const menuCls = useMenuUI({ content: 'min-w-52' })
const itemCls = menuItem({ justify: 'start', class: 'relative pl-7' })

const labels = computed<Record<RunTimeLimit, string>>(() => ({
  off: ai.value.runTimeLimitOff,
  '2m': ai.value.runTimeLimitTwo,
  '10m': ai.value.runTimeLimitTen
}))
const limit = computed({
  get: () => runTimeLimit.value,
  set: (value: string) => {
    const chosen = RUN_TIME_LIMITS.find((candidate) => candidate === value)
    if (chosen) runTimeLimit.value = chosen
  }
})
</script>

<template>
  <DropdownMenuRoot :modal="false">
    <DropdownMenuTrigger as-child>
      <IconButton :label="ai.chatOptions" size="sm" data-test-id="chat-options-trigger">
        <icon-hugeicons-settings-01 class="size-3.5" />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        side="top"
        align="end"
        :side-offset="6"
        :class="menuCls.content"
        data-test-id="chat-options-menu"
      >
        <DropdownMenuLabel :class="menuCls.label">{{ ai.runTimeLimit }}</DropdownMenuLabel>
        <DropdownMenuRadioGroup v-model="limit">
          <DropdownMenuRadioItem
            v-for="value in RUN_TIME_LIMITS"
            :key="value"
            :value="value"
            :class="itemCls"
            :data-test-id="`chat-time-limit-${value}`"
          >
            <DropdownMenuItemIndicator class="absolute left-2">
              <icon-hugeicons-check class="size-3.5" />
            </DropdownMenuItemIndicator>
            {{ labels[value] }}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator :class="menuCls.separator" />
        <DropdownMenuItem
          :class="itemCls"
          data-test-id="provider-settings-trigger"
          @select="emit('settings')"
        >
          <icon-hugeicons-settings-01 class="absolute left-2 size-3.5" aria-hidden="true" />
          {{ ai.chatAllSettings }}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
