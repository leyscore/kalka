<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from 'reka-ui'

import type { VariableType } from '@kalka/scene-graph'
import { useI18n, variablesAddTestId, vTestId } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import { useAfterClose } from '@/components/variables/menu/useAfterClose'
import { TOKEN_TYPE_ORDER, TOKEN_TYPES } from '@/components/variables/token-types'
import { useTokensPanel } from '@/components/variables/useTokensPanel'

/** Adds a variable of the type picked. `labelled` puts words on the button, given the room. */
const { labelled = false } = defineProps<{ labelled?: boolean }>()

const { panels, variableTypes: types } = useI18n()
const { add, nameAdded } = useTokensPanel()
const classes = useMenuUI({ content: 'w-48', item: 'justify-start gap-2' })

/** Typing its name comes once the menu is gone; until then the keys are still the menu's. */
const { after, closed } = useAfterClose()
function pick(type: VariableType) {
  add(type)
  after(nameAdded)
}
</script>

<template>
  <DropdownMenuRoot>
    <!-- The menu hangs from the element its trigger first had, so the other button gets its own. -->
    <DropdownMenuTrigger :key="labelled ? 'button' : 'icon'" as-child>
      <AppButton v-if="labelled" size="sm" variant="soft" data-test-id="variables-add-variable">
        <template #leading><icon-hugeicons-plus class="size-3.5" /></template>
        {{ panels.createVariable }}
      </AppButton>
      <IconButton
        v-else
        size="sm"
        :label="panels.createVariable"
        data-test-id="variables-add-variable"
      >
        <icon-hugeicons-plus class="size-4" />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        :class="classes.content"
        side="bottom"
        align="end"
        :side-offset="4"
        @close-auto-focus="closed"
      >
        <DropdownMenuItem
          v-for="type in TOKEN_TYPE_ORDER"
          :key="type"
          v-test-id="variablesAddTestId(type)"
          :class="classes.item"
          @select="pick(type)"
        >
          <component :is="TOKEN_TYPES[type].icon" :class="classes.icon" />
          <span class="flex min-w-0 flex-1 flex-col">
            <span>{{ types[TOKEN_TYPES[type].label] }}</span>
            <span class="truncate text-[10px] text-muted">{{ types[TOKEN_TYPES[type].hint] }}</span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
