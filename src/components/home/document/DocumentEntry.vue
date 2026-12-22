<script setup lang="ts">
import type { HTMLAttributes } from 'vue'

import { useI18n } from '@kalka/vue'

import { useSlotClasses } from '@/components/ui/styles'
import { documentEntry } from '@/theme/home/document-entry'

interface DocumentEntryProps {
  name: string
  metadata: string
  /** A short word beside the name, such as Draft for a file never saved. */
  badge?: string
  previewURL?: string | null
  view?: 'grid' | 'list'
  /** The last file opened, shown larger in the grid with a button to continue it. */
  lead?: boolean
  disabled?: boolean
  class?: HTMLAttributes['class']
}

/** A file on Home: a frame with its picture in the grid, a row in the list. */
const {
  view = 'grid',
  lead = false,
  disabled = false,
  previewURL,
  badge,
  metadata,
  name,
  class: className
} = defineProps<DocumentEntryProps>()
const emit = defineEmits<{ open: [] }>()
defineSlots<{ actions?: () => unknown }>()

const { files } = useI18n()
const classes = useSlotClasses(
  () => documentEntry({ view, lead: lead && view === 'grid' }),
  () => undefined,
  () => ({ slot: 'root', class: className })
)
/** The theme puts one selection handle on each corner. */
const CORNERS = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const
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
      <icon-hugeicons-file-image v-if="view === 'list'" :class="classes.icon" />
      <span data-slot="body" :class="classes.body">
        <span data-slot="name" :class="classes.name">{{ name }}</span>
        <span v-if="badge" data-slot="badge" :class="classes.badge">{{ badge }}</span>
        <span data-slot="metadata" :class="classes.metadata">{{ metadata }}</span>
      </span>
      <span v-if="view === 'list'" :class="classes.trailingMetadata">{{ metadata }}</span>
      <span v-else data-slot="preview" :class="classes.preview">
        <img v-if="previewURL" alt="" :class="classes.image" :src="previewURL" />
        <icon-hugeicons-file-image v-else :class="classes.fallback" />
        <span v-if="lead" :class="classes.continueBar">
          <span :class="classes.continueText">{{ metadata }}</span>
          <span :class="classes.continueButton">
            {{ files.continueFile }}<icon-hugeicons-arrow-right-01 class="size-3.5" />
          </span>
        </span>
        <i v-for="corner in CORNERS" :key="corner" aria-hidden="true" :class="classes[corner]" />
      </span>
    </button>
    <div v-if="$slots.actions" data-slot="actions" :class="classes.actions">
      <slot name="actions" />
    </div>
  </div>
</template>
