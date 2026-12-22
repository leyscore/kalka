<script setup lang="ts">
import {
  SelectContent,
  SelectPortal,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectViewport
} from 'reka-ui'

/** The list a select opens over the page, under its field. */
const { gap = 2 } = defineProps<{
  /** Whether the list is drawn; it may outlast its closing for a while. */
  active: boolean
  /** Arrows at the ends of a list too long to show whole. */
  arrows?: boolean
  /** Pixels between the field and the list. */
  gap?: number
  classes: { readonly content: string; readonly viewport: string }
}>()

const arrow = 'flex items-center justify-center py-0.5 text-muted'
</script>

<template>
  <SelectPortal v-if="active">
    <SelectContent :class="classes.content" position="popper" :side-offset="gap">
      <SelectScrollUpButton v-if="arrows" :class="arrow">
        <icon-hugeicons-chevron-up class="size-3.5" />
      </SelectScrollUpButton>
      <SelectViewport :class="classes.viewport"><slot /></SelectViewport>
      <SelectScrollDownButton v-if="arrows" :class="arrow">
        <icon-hugeicons-chevron-down class="size-3.5" />
      </SelectScrollDownButton>
    </SelectContent>
  </SelectPortal>
</template>
