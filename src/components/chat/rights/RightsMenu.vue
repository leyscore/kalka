<script setup lang="ts" generic="Value extends string">
import {
  DropdownMenuContent as MenuContent,
  DropdownMenuItemIndicator as MenuIndicator,
  DropdownMenuLabel as MenuLabel,
  DropdownMenuPortal as MenuPortal,
  DropdownMenuRadioGroup as MenuChoices,
  DropdownMenuRadioItem as MenuChoice,
  DropdownMenuRoot as MenuRoot,
  DropdownMenuTrigger as MenuTrigger
} from 'reka-ui'
import { computed, type Component } from 'vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import { slotClasses } from '@/components/ui/styles'
import { chatRightsTheme } from '@/theme/chat/rights'

import type { RightChoice } from './choices'

/** One right of the agent under the field: its icon says what is allowed, its menu changes it. */
const {
  choices,
  heading,
  icon,
  name,
  restricted = false
} = defineProps<{
  /** What the menu decides, above its choices. */
  heading: string
  /** Names the menu in test ids. */
  name: string
  choices: readonly RightChoice<Value>[]
  /** Shown instead of the chosen one's icon. */
  icon?: Component
  /** The agent is held back, which the icon says in color. */
  restricted?: boolean
}>()
const chosen = defineModel<Value>({ required: true })
defineSlots<{
  /** More rows under the choices. */
  default?: () => unknown
}>()

const classes = slotClasses(chatRightsTheme())
const menu = useMenuUI({ content: 'w-72 max-w-(--reka-dropdown-menu-content-available-width)' })
const row = menuItem({ justify: 'start', class: classes.row })
const current = computed(() => choices.find(({ value }) => value === chosen.value))

function choose(value: unknown) {
  const choice = choices.find((entry) => entry.value === value)
  if (choice) chosen.value = choice.value
}
</script>

<template>
  <MenuRoot :modal="false">
    <MenuTrigger as-child>
      <IconButton
        size="sm"
        :class="classes.trigger"
        :data-restricted="restricted"
        :data-test-id="`chat-${name}-trigger`"
        :label="`${heading}: ${current?.label}`"
      >
        <component :is="icon ?? current?.icon" :class="classes.triggerIcon" />
      </IconButton>
    </MenuTrigger>
    <MenuPortal>
      <MenuContent
        :class="menu.content"
        :collision-padding="8"
        :data-test-id="`chat-${name}-menu`"
        :side-offset="6"
        align="start"
        side="top"
      >
        <MenuLabel :class="menu.label">{{ heading }}</MenuLabel>
        <MenuChoices :model-value="chosen" @update:model-value="choose">
          <MenuChoice
            v-for="choice in choices"
            :key="choice.value"
            :class="row"
            :data-test-id="`chat-${name}-${choice.value}`"
            :text-value="choice.label"
            :value="choice.value"
          >
            <span :class="classes.tile" aria-hidden="true">
              <component :is="choice.icon" :class="classes.icon" />
            </span>
            <span :class="classes.words">
              <span :class="classes.label">{{ choice.label }}</span>
              <span :class="classes.hint">{{ choice.hint }}</span>
            </span>
            <MenuIndicator :class="classes.mark">
              <icon-hugeicons-tick-02 :class="classes.icon" />
            </MenuIndicator>
          </MenuChoice>
        </MenuChoices>
        <slot />
      </MenuContent>
    </MenuPortal>
  </MenuRoot>
</template>
