<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import type { MenuActionGroup } from '@/components/properties/panel/actions'
import Tip from '@/components/ui/overlay/Tip.vue'

import { useLayerVariableModes } from './use'

/** Sets the mode, such as Dark, a layer reads each collection's variables in. */
const { variables } = useI18n()
const { collections, rows, setMode } = useLayerVariableModes()

const groups = computed(() => {
  const chosen = new Map(rows.value.map(({ collection, value }) => [collection.id, value]))
  return collections.value.map(({ id, modes, name }): MenuActionGroup => ({
    heading: name,
    actions: modes.map((mode) => ({
      id: `variable-mode-${mode.modeId}`,
      label: mode.name,
      checked: chosen.get(id) === mode.modeId,
      run: () => setMode(id, mode.modeId)
    }))
  }))
})
</script>

<template>
  <ActionMenu v-if="collections.length > 0" width="min-w-44" :groups="groups">
    <Tip :label="variables.applyVariableMode">
      <DropdownMenuTrigger
        data-test-id="apply-variable-mode"
        :aria-label="variables.applyVariableMode"
        class="flex size-6 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-surface data-[state=open]:bg-active data-[state=open]:text-surface"
      >
        <icon-hugeicons-hexagon class="size-3.5" />
      </DropdownMenuTrigger>
    </Tip>
  </ActionMenu>
</template>
