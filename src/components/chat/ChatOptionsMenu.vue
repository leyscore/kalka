<script setup lang="ts">
import {
  DropdownMenuContent as MenuContent,
  DropdownMenuItem as MenuItem,
  DropdownMenuItemIndicator as MenuIndicator,
  DropdownMenuLabel as MenuLabel,
  DropdownMenuPortal as MenuPortal,
  DropdownMenuRadioGroup as MenuChoices,
  DropdownMenuRadioItem as MenuChoice,
  DropdownMenuRoot as MenuRoot,
  DropdownMenuSeparator as MenuSeparator,
  DropdownMenuTrigger as MenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { runTimeLimit } from '@/app/ai/chat/progress/time-limit'
import { RUN_TIME_LIMITS, type RunTimeLimit } from '@/app/settings/preferences/store'
import IconButton from '@/components/ui/button/IconButton.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import { slotClasses } from '@/components/ui/styles'
import { chatComposerTheme } from '@/theme/chat/composer'

/** The chat's gear: how long a reply may run, then the way to every other AI setting. */
const emit = defineEmits<{ settings: [] }>()
const t = useAIMessages()
const classes = slotClasses(chatComposerTheme())
const menu = useMenuUI({ content: 'min-w-52' })
const row = menuItem({ justify: 'start', class: classes.optionRow })

const limits = computed(() => {
  const names: Record<RunTimeLimit, string> = {
    off: t.value.runTimeLimitOff,
    '2m': t.value.runTimeLimitTwo,
    '10m': t.value.runTimeLimitTen
  }
  return RUN_TIME_LIMITS.map((value) => ({ value, name: names[value] }))
})
function setLimit(chosen: unknown) {
  const limit = RUN_TIME_LIMITS.find((value) => value === chosen)
  if (limit) runTimeLimit.value = limit
}
</script>

<template>
  <MenuRoot :modal="false">
    <MenuTrigger as-child>
      <IconButton data-test-id="chat-options-trigger" size="sm" :label="t.chatOptions">
        <icon-hugeicons-settings-01 :class="classes.toolIcon" />
      </IconButton>
    </MenuTrigger>
    <MenuPortal>
      <MenuContent
        data-test-id="chat-options-menu"
        :class="menu.content"
        :side-offset="6"
        align="end"
        side="top"
      >
        <MenuLabel :class="menu.label">{{ t.runTimeLimit }}</MenuLabel>
        <MenuChoices :model-value="runTimeLimit" @update:model-value="setLimit">
          <MenuChoice
            v-for="{ name, value } in limits"
            :key="value"
            :class="row"
            :data-test-id="`chat-time-limit-${value}`"
            :value="value"
          >
            <MenuIndicator :class="classes.optionMark">
              <icon-hugeicons-check :class="classes.toolIcon" />
            </MenuIndicator>
            {{ name }}
          </MenuChoice>
        </MenuChoices>
        <MenuSeparator :class="menu.separator" />
        <MenuItem data-test-id="provider-settings-trigger" :class="row" @select="emit('settings')">
          <icon-hugeicons-settings-01
            :class="[classes.optionMark, classes.toolIcon]"
            aria-hidden="true"
          />
          {{ t.chatAllSettings }}
        </MenuItem>
      </MenuContent>
    </MenuPortal>
  </MenuRoot>
</template>
