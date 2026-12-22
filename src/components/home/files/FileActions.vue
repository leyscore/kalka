<script setup lang="ts">
import { DropdownMenuItem } from 'reka-ui'

import { useI18n } from '@kalka/vue'

import FileMenu from '@/components/home/files/FileMenu.vue'
import { menuItem } from '@/components/ui/menu/menu'

/**
 * The menu of a file on Home, as the server's files have one: Duplicate, as Figma's, and Delete
 * for a draft.
 */
const { name, deletable = false } = defineProps<{ name: string; deletable?: boolean }>()
const emit = defineEmits<{ duplicate: []; delete: [] }>()

const { files } = useI18n()
const row = menuItem()
</script>

<template>
  <FileMenu :name="name">
    <DropdownMenuItem :class="row" @select="emit('duplicate')">
      {{ files.duplicateFile }}
    </DropdownMenuItem>
    <DropdownMenuItem v-if="deletable" :class="row" @select="emit('delete')">
      {{ files.deleteDraft }}
    </DropdownMenuItem>
  </FileMenu>
</template>
