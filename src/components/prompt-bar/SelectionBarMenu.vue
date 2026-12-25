<script setup lang="ts">
import {
  DropdownMenuContent as MenuContent,
  DropdownMenuItem as MenuItem,
  DropdownMenuPortal as MenuPortal,
  DropdownMenuRoot as MenuRoot,
  DropdownMenuSeparator as MenuSeparator,
  DropdownMenuTrigger as MenuTrigger
} from 'reka-ui'

import { useMenuUI } from '@/components/ui/menu/menu'
import { selectionBarTheme } from '@/theme/chat/prompt-bar'

import type { SelectionChoice } from './handle'

/** An action of the bar under a screen that first asks which one, each said in a few words. */
const { label, heading, choices, disabled } = defineProps<{
  label: string
  heading: string
  choices: readonly SelectionChoice[]
  disabled?: boolean
}>()

const ui = selectionBarTheme()
const menu = useMenuUI({ content: 'min-w-60', item: ui.choice() })
</script>

<template>
  <MenuRoot :modal="false">
    <MenuTrigger :class="ui.action()" :disabled="disabled">
      <slot name="icon" />
      {{ label }}
    </MenuTrigger>
    <MenuPortal>
      <MenuContent :class="menu.content" :side-offset="8" align="start" side="top">
        <p :class="menu.label">{{ heading }}</p>
        <template v-for="choice in choices" :key="choice.label">
          <MenuSeparator v-if="choice.apart" :class="menu.separator" />
          <MenuItem :class="menu.item" @select="choice.run()">
            <span :class="ui.choiceName()">{{ choice.label }}</span>
            <span v-if="choice.hint" :class="ui.choiceHint()">{{ choice.hint }}</span>
          </MenuItem>
        </template>
      </MenuContent>
    </MenuPortal>
  </MenuRoot>
</template>
