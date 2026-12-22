<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot } from 'reka-ui'
import { toRef } from 'vue'

import { useCanvasVirtualReference } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'

type Anchor = Parameters<typeof useCanvasVirtualReference>[2]['value']

/**
 * A field laid over what it edits on the canvas, which it follows as the view moves. The field
 * takes the focus itself, once its text can be selected. Attributes go to the box around it.
 */
defineOptions({ inheritAttrs: false })
const { canvas, anchor, above } = defineProps<{
  canvas: HTMLElement | null
  /** The part of the canvas being edited; without one the field is gone. */
  anchor: Anchor
  /** How far above the part the field stands; less than nothing lays it over the part. */
  above: number
}>()

const reference = useCanvasVirtualReference(
  toRef(() => canvas),
  useEditorStore(),
  toRef(() => anchor)
)
</script>

<template>
  <PopoverRoot :open="anchor !== null">
    <PopoverPortal v-if="anchor && reference">
      <PopoverContent
        v-bind="$attrs"
        side="top"
        :side-offset="above"
        :reference="reference"
        :collision-padding="8"
        @open-auto-focus.prevent
      >
        <slot />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
