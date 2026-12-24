<script setup lang="ts">
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator
} from 'reka-ui'
import { computed } from 'vue'

import { useDesignCheckMessages } from '@kalka/vue'

import {
  setDesignCheckPreset,
  setDesignIssuesOnCanvas,
  turnOnDesignCheckRules
} from '@/app/settings/preferences/apply'
import { appPreferences } from '@/app/settings/preferences/store'
import IconButton from '@/components/ui/button/IconButton.vue'
import ButtonMenu from '@/components/ui/menu/ButtonMenu.vue'
import { menuItem } from '@/components/ui/menu/menu'
import { namedChoices } from '@/components/ui/select/choices'

import MenuTick from './MenuTick.vue'
import { PRESET_NAMES } from './presets'

/** Which rules the design check applies, and whether the canvas marks what they find. */
const messages = useDesignCheckMessages()
// Room on the left for the tick, on every item so their texts line up.
const item = menuItem({ class: 'relative pl-7', justify: 'start' })

const chosen = computed(() => appPreferences.value.designCheck)
const turnedOff = computed(() => chosen.value.disabledRules.length)
</script>

<template>
  <ButtonMenu :modal="false" :ui="{ content: 'min-w-56' }">
    <template #trigger>
      <IconButton :label="messages.rules" size="xs">
        <icon-hugeicons-settings-02 class="size-3.5" />
      </IconButton>
    </template>
    <template #default="{ classes: menu }">
      <DropdownMenuLabel :class="menu.label">{{ messages.rules }}</DropdownMenuLabel>
      <DropdownMenuRadioGroup :model-value="chosen.preset">
        <DropdownMenuRadioItem
          v-for="{ value, label } in namedChoices(messages, PRESET_NAMES)"
          :key="value"
          :class="item"
          v-bind="{ value }"
          @select="setDesignCheckPreset(value)"
        >
          <MenuTick />
          {{ label }}
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>

      <template v-if="turnedOff > 0">
        <DropdownMenuSeparator :class="menu.separator" />
        <DropdownMenuItem :class="item" @select="turnOnDesignCheckRules">
          {{ messages.turnOnRules({ count: turnedOff }) }}
        </DropdownMenuItem>
      </template>

      <DropdownMenuSeparator :class="menu.separator" />
      <DropdownMenuCheckboxItem
        :class="item"
        :model-value="chosen.showOnCanvas"
        @update:model-value="setDesignIssuesOnCanvas"
      >
        <MenuTick />
        {{ messages.showOnCanvas }}
      </DropdownMenuCheckboxItem>
    </template>
  </ButtonMenu>
</template>
