<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from 'reka-ui'

import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { useMenuUI } from '@/components/ui/menu/menu'

/** The three dots of a file on Home and the menu they open; its rows are the caller's. */
const { name } = defineProps<{ name: string }>()
defineSlots<{ default: () => unknown }>()

const { files } = useI18n()
const { content } = useMenuUI()
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger as-child>
      <IconButton class="bg-white/90 shadow-sm" :label="files.fileActions({ name })">
        <icon-hugeicons-more-horizontal class="size-4" />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent align="end" :side-offset="6" :class="content"
        ><slot
      /></DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
