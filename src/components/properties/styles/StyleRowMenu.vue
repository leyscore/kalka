<script setup lang="ts">
import { computed } from 'vue'

import type { SharedStyleKind } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import MenuRows from '@/components/menu-rows/MenuRows.vue'
import type { MenuActionGroup } from '@/components/menu-rows/rows'
import IconButton from '@/components/ui/button/IconButton.vue'
import ButtonMenu from '@/components/ui/menu/ButtonMenu.vue'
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
/** Renaming opens a field, which the menu would take the keyboard from as it closes. */
const { after, closed } = useAfterClose()

const groups = computed((): MenuActionGroup[] => {
  const t = panels.value
  const id = (action: string) => `${kind}-style-${action}`
  return [
    {
      actions: [
        { id: id('rename'), label: t.renameStyle, run: () => after(() => emit('rename')) },
        { id: id('duplicate'), label: t.duplicateStyle, run: () => emit('duplicate') },
        { id: id('up'), label: t.moveStyleUp, disabled: first, run: () => emit('move', 'up') },
        { id: id('down'), label: t.moveStyleDown, disabled: last, run: () => emit('move', 'down') }
      ]
    },
    { actions: [{ id: id('delete'), label: t.deleteStyle, run: () => emit('remove') }] }
  ]
})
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
    <MenuRows :groups="groups" />
  </ButtonMenu>
</template>
