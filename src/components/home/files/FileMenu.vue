<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import ButtonMenu from '@/components/ui/menu/ButtonMenu.vue'

/** The three dots of a file on Home and the menu they open; its rows are the caller's. */
const { name } = defineProps<{ name: string }>()
defineSlots<{ default: () => unknown }>()
const { files } = useI18n()
</script>

<template>
  <ButtonMenu :offset="6">
    <template #trigger>
      <IconButton class="bg-white/90 shadow-sm" :label="files.fileActions({ name })">
        <icon-hugeicons-more-horizontal class="size-4" />
      </IconButton>
    </template>
    <slot />
  </ButtonMenu>
</template>
