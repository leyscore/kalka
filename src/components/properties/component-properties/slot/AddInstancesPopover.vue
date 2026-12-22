<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, type SlotInstanceOption } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'

import SlotComponentPicker from './SlotComponentPicker.vue'

/**
 * The + of a slot: adds an instance to its content. A slot that takes only its preferred
 * components lists no others; any other slot lists them all under two headings.
 */
const { options, preferredOnly = false } = defineProps<{
  options: SlotInstanceOption[]
  preferredOnly?: boolean
}>()
const emit = defineEmits<{ add: [id: string] }>()
defineSlots<{ thumbnail?(props: { id: string }): unknown }>()
const { panels } = useI18n()

const groups = computed(() => {
  const preferred = options.filter((option) => option.preferred)
  if (preferredOnly) return [{ options: preferred }]
  return [
    { heading: panels.value.preferredInstances, options: preferred },
    {
      heading: panels.value.allInstances,
      options: options.filter((option) => !option.preferred)
    }
  ]
})
</script>

<template>
  <SlotComponentPicker
    :groups="groups"
    :heading="panels.addInstances"
    @pick="(id) => emit('add', id)"
  >
    <template #trigger>
      <IconButton data-property="slot-add-instances" :label="panels.addInstances">
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
    </template>
    <template v-if="$slots.thumbnail" #thumbnail="{ id }">
      <slot name="thumbnail" :id="id" />
    </template>
  </SlotComponentPicker>
</template>
