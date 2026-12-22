<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { DialogDescription, DialogTitle, VisuallyHidden } from 'reka-ui'
import { computed, ref } from 'vue'

import {
  CommandPaletteRoot,
  shortcutPlatform,
  useCommandMessages,
  useCommonMessages
} from '@kalka/vue'

import { getActiveEditorStoreOrNull } from '@/app/editor/active-store'
import { usePagePaletteGroup } from '@/app/editor/pages/palette'
import { shortcutCode } from '@/app/shell/keyboard/layout'
import { useAppMenu } from '@/app/shell/menu/app-menu'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppDialogRoot from '@/components/ui/dialog/AppDialogRoot.vue'
import { slotClasses } from '@/components/ui/styles'
import { commandPaletteTheme } from '@/theme/command-palette'

const open = ref(false)
const messages = useCommandMessages()
const common = useCommonMessages()

const { commandGroups } = useAppMenu()
const pages = usePagePaletteGroup()
const groups = computed(() => [pages.value ?? [], commandGroups.value].flat())

const labels = computed(() => ({
  paletteLabel: messages.value.paletteAriaLabel,
  searchLabel: messages.value.paletteSearchAriaLabel,
  searchPlaceholder: messages.value.paletteSearchPlaceholder,
  empty: messages.value.paletteNoCommands,
  back: messages.value.paletteBack
}))
const classes = slotClasses(commandPaletteTheme())

/** The platform's own modifier and K, with nothing else held. */
function opensPalette(event: KeyboardEvent): boolean {
  const { altKey, ctrlKey, metaKey, shiftKey } = event
  const [modifier, other] = shortcutPlatform() === 'mac' ? [metaKey, ctrlKey] : [ctrlKey, metaKey]
  return modifier && !other && !altKey && !shiftKey && shortcutCode(event) === 'KeyK'
}

useEventListener('keydown', (event) => {
  // In the text being edited, ⌘K creates a link, as in Figma.
  if (!opensPalette(event) || getActiveEditorStoreOrNull()?.state.editingTextId) return
  event.preventDefault()
  open.value = true
})
</script>

<template>
  <!-- Held by its top, so the search stays still while the results under it come and go. -->
  <AppDialogRoot
    v-model:open="open"
    size="md"
    :ui="{
      content: 'top-[15vh] w-[min(40rem,94vw)] translate-y-0 p-0',
      overlay: 'bg-black/40'
    }"
  >
    <VisuallyHidden>
      <DialogTitle>{{ messages.paletteAriaLabel }}</DialogTitle>
      <DialogDescription>{{ messages.paletteDescription }}</DialogDescription>
    </VisuallyHidden>
    <CommandPaletteRoot :groups="groups" :labels="labels" :ui="classes" @select="open = false">
      <template #search-leading>
        <icon-hugeicons-search-01 class="mx-2 size-5 shrink-0 text-muted" />
      </template>
      <template #search-trailing>
        <IconButton class="ml-2" size="md" :label="common.close" @click="open = false">
          <icon-hugeicons-x class="size-5" />
        </IconButton>
      </template>
      <template #item-icon="{ item }">
        <component :is="item.icon" v-if="item.icon" class="size-4" />
      </template>
      <template #empty>
        <p class="px-4 py-8 text-center text-xs text-muted">{{ messages.paletteNoCommands }}</p>
      </template>
    </CommandPaletteRoot>
  </AppDialogRoot>
</template>
