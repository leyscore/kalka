<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed } from 'vue'

import { editorCommandMetadata, formatShortcut, useEditorCommands, useI18n } from '@kalka/vue'

import ActionMenu, { type MenuAction } from '@/components/properties/panel/ActionMenu.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

/** Makes components of the selection; several layers can become one, one each, or a set. */
const { getCommand, runCommand } = useEditorCommands()
const { commands } = useI18n()

const WAYS = ['createComponent', 'createMultipleComponents', 'createComponentSet'] as const

const actions = computed(() =>
  WAYS.map((way): MenuAction => {
    const command = `selection.${way}` as const
    const { enabled, label } = getCommand(command)
    return {
      id: `component-create-${way}`,
      label,
      shortcut: formatShortcut(editorCommandMetadata(command).shortcut),
      disabled: !enabled.value,
      run: () => runCommand(command)
    }
  })
)
</script>

<template>
  <ActionMenu :groups="[{ actions }]" width="min-w-52">
    <Tip :label="commands.createComponent">
      <DropdownMenuTrigger as-child>
        <button
          :aria-label="commands.createComponent"
          data-test-id="component-create-trigger"
          class="flex h-7 items-center gap-1 rounded-md px-1.5 text-muted hover:bg-hover hover:text-surface data-[state=open]:bg-active data-[state=open]:text-surface"
        >
          <icon-hugeicons-component class="size-4" />
          <icon-hugeicons-chevron-down class="size-3" />
        </button>
      </DropdownMenuTrigger>
    </Tip>
  </ActionMenu>
</template>
