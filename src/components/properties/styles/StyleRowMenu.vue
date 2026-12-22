<script setup lang="ts">
import { DropdownMenuItem, DropdownMenuSeparator } from 'reka-ui'

import type { SharedStyleKind } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import ButtonMenu from '@/components/ui/menu/ButtonMenu.vue'
import { menuItem } from '@/components/ui/menu/menu'
import { useAfterClose } from '@/components/ui/menu/useAfterClose'

/** What can be done to a style of the Local styles list. */
const { kind, first, last } = defineProps<{
  kind: SharedStyleKind
  first: boolean
  last: boolean
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{
  rename: []
  duplicate: []
  move: [direction: 'up' | 'down']
  remove: []
}>()

const { panels } = useI18n()
const row = menuItem({ justify: 'start' })
/** Renaming opens a field, which the menu would take the keyboard from as it closes. */
const { after, closed } = useAfterClose()
</script>

<template>
  <ButtonMenu
    v-model:open="open"
    :modal="false"
    :ui="{ content: 'min-w-44' }"
    @close-auto-focus="closed"
  >
    <template #trigger>
      <IconButton
        :label="panels.styleActions"
        class="opacity-0 group-hover/style:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
        :data-test-id="`${kind}-style-actions`"
      >
        <icon-hugeicons-more-horizontal class="size-3.5" />
      </IconButton>
    </template>
    <template #default="{ classes }">
      <DropdownMenuItem :class="row" @select="after(() => emit('rename'))">
        {{ panels.renameStyle }}
      </DropdownMenuItem>
      <DropdownMenuItem
        :class="row"
        :data-test-id="`${kind}-style-duplicate`"
        @select="emit('duplicate')"
      >
        {{ panels.duplicateStyle }}
      </DropdownMenuItem>
      <DropdownMenuItem :class="row" :disabled="first" @select="emit('move', 'up')">
        {{ panels.moveStyleUp }}
      </DropdownMenuItem>
      <DropdownMenuItem :class="row" :disabled="last" @select="emit('move', 'down')">
        {{ panels.moveStyleDown }}
      </DropdownMenuItem>
      <DropdownMenuSeparator :class="classes.separator" />
      <DropdownMenuItem :class="row" @select="emit('remove')">
        {{ panels.deleteStyle }}
      </DropdownMenuItem>
    </template>
  </ButtonMenu>
</template>
