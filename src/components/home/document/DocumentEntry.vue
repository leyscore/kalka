<script setup lang="ts">
import { ref, type HTMLAttributes } from 'vue'

import { tintOf } from '@/app/home/folder-tint'
import { useSlotClasses } from '@/components/ui/styles'
import { documentEntry } from '@/theme/home/document-entry'

import FolderShape from './FolderShape.vue'

interface DocumentEntryProps {
  name: string
  metadata: string
  /** A short word beside the name, such as Draft for a file never saved. */
  badge?: string
  previewURL?: string | null
  view?: 'grid' | 'list'
  disabled?: boolean
  class?: HTMLAttributes['class']
}

/** A file on Home: a folder in the grid, a row in the list. */
const {
  view = 'grid',
  disabled = false,
  previewURL,
  badge,
  metadata,
  name,
  class: className
} = defineProps<DocumentEntryProps>()
const emit = defineEmits<{ open: [] }>()
defineSlots<{ actions?: () => unknown }>()

const classes = useSlotClasses(
  () => documentEntry({ view }),
  () => undefined,
  () => ({ slot: 'root', class: className })
)

const tint = ref<string | null>(null)
function readTint({ currentTarget }: Event): void {
  if (currentTarget instanceof HTMLImageElement) tint.value = tintOf(currentTarget)
}
</script>

<template>
  <div data-slot="document-entry" :class="classes.root">
    <button
      data-slot="trigger"
      type="button"
      :class="classes.trigger"
      :disabled="disabled"
      @click="emit('open')"
    >
      <FolderShape v-if="view === 'grid'" :tint="tint" :opens="!disabled">
        <img v-if="previewURL" alt="" :class="classes.image" :src="previewURL" @load="readTint" />
        <icon-hugeicons-file-image v-else :class="classes.fallback" />
        <template #front>
          <span data-slot="body" :class="classes.body">
            <span data-slot="name" :class="classes.name">{{ name }}</span>
            <span v-if="badge" data-slot="badge" :class="classes.badge">{{ badge }}</span>
            <span data-slot="metadata" :class="classes.metadata">{{ metadata }}</span>
          </span>
        </template>
      </FolderShape>
      <template v-else>
        <span data-slot="body" :class="classes.body">
          <span data-slot="name" :class="classes.name">{{ name }}</span>
          <span v-if="badge" data-slot="badge" :class="classes.badge">{{ badge }}</span>
          <span data-slot="metadata" :class="classes.metadata">{{ metadata }}</span>
        </span>
        <span data-slot="preview" :class="classes.preview">
          <img v-if="previewURL" alt="" :class="classes.image" :src="previewURL" />
          <icon-hugeicons-file-image v-else :class="classes.fallback" />
        </span>
      </template>
    </button>
    <div v-if="$slots.actions || view === 'list'" data-slot="actions" :class="classes.actions">
      <slot name="actions" />
    </div>
  </div>
</template>
