<script setup lang="ts">
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { useDesignCheckMessages } from '@kalka/vue'

import {
  setDesignCheckPreset,
  setDesignIssuesOnCanvas,
  turnOnDesignCheckRules
} from '@/app/settings/preferences/apply'
import { appPreferences, DESIGN_CHECK_PRESETS } from '@/app/settings/preferences/store'
import IconButton from '@/components/ui/button/IconButton.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'

import MenuTick from './MenuTick.vue'
import { usePresetLabels } from './usePresetLabels'

/** Which rules the design check applies, and whether the canvas marks what they find. */
const messages = useDesignCheckMessages()
const presets = usePresetLabels()
const menu = useMenuUI({ content: 'min-w-56' })
// Room on the left for the tick, on every item so their texts line up.
const item = menuItem({ class: 'relative pl-7', justify: 'start' })

const chosen = computed(() => appPreferences.value.designCheck)
const turnedOff = computed(() => chosen.value.disabledRules.length)
</script>

<template>
  <DropdownMenuRoot :modal="false">
    <DropdownMenuTrigger as-child>
      <IconButton :label="messages.rules" size="xs">
        <icon-hugeicons-settings-02 class="size-3.5" />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent align="end" side="bottom" :side-offset="4" :class="menu.content">
        <DropdownMenuLabel :class="menu.label">{{ messages.rules }}</DropdownMenuLabel>
        <DropdownMenuRadioGroup :model-value="chosen.preset">
          <DropdownMenuRadioItem
            v-for="preset in DESIGN_CHECK_PRESETS"
            :key="preset"
            :value="preset"
            :class="item"
            @select="setDesignCheckPreset(preset)"
          >
            <MenuTick />
            {{ presets[preset] }}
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
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
