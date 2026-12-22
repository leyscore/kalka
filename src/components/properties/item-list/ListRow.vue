<script setup lang="ts">
import type { ClassValue } from 'tailwind-variants'
import type { VNode } from 'vue'

import {
  PropertyListItem,
  PropertyListRemove,
  PropertyListVisibility,
  useI18n,
  type PropertyListKey
} from '@kalka/vue'

import Tip from '@/components/ui/overlay/Tip.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'

import { LIST_KINDS } from './kinds'

/** One item of a `ListSection`, with the buttons that hide and remove it. */
const {
  class: className,
  index,
  list
} = defineProps<{
  list: PropertyListKey
  index: number
  class?: ClassValue
}>()
const emit = defineEmits<{ remove: [] }>()
defineSlots<{
  default(): VNode[]
  /** A second line across the row. */
  details?(): VNode[]
}>()

const { panels } = useI18n()
const BUTTON =
  'flex size-6 shrink-0 cursor-pointer items-center justify-center rounded border-none bg-transparent p-0 text-muted hover:bg-hover hover:text-surface'
</script>

<template>
  <PropertyListItem
    v-slot="{ hidden }"
    as-child
    :prop-key="list"
    :index="index"
    :class="className"
    :data-property="list"
    :data-index="index"
  >
    <PanelItemRow>
      <slot />
      <template v-if="$slots.details" #details><slot name="details" /></template>
      <template #rail="{ removeClass }">
        <Tip :label="panels.toggleVisibility">
          <PropertyListVisibility
            :prop-key="list"
            :index="index"
            :aria-label="panels.toggleVisibility"
            :class="BUTTON"
          >
            <icon-hugeicons-eye-off v-if="hidden" class="size-3.5" />
            <icon-hugeicons-eye v-else class="size-3.5" />
          </PropertyListVisibility>
        </Tip>
        <Tip :label="panels[LIST_KINDS[list].remove]">
          <PropertyListRemove
            :prop-key="list"
            :index="index"
            :aria-label="panels[LIST_KINDS[list].remove]"
            :class="[removeClass, BUTTON]"
            @remove="emit('remove')"
          >
            <icon-hugeicons-minus class="size-3.5" />
          </PropertyListRemove>
        </Tip>
      </template>
    </PanelItemRow>
  </PropertyListItem>
</template>
