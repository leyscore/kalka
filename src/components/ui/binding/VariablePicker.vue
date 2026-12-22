<script setup lang="ts">
import { computed } from 'vue'

import type { Fill } from '@kalka/scene-graph'

import AppButton from '@/components/ui/button/AppButton.vue'
import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import AppPicker, { type AppPickerItem } from '@/components/ui/select/AppPicker.vue'

import BindingTrigger from './BindingTrigger.vue'
import CreateVariable from './CreateVariable.vue'
import type { VariablePickerProps } from './picker'
import { useBindingFieldUI, type BindingLook } from './ui'

/**
 * Chooses the variable a value is bound to. The properties panel binds a layer's field with it
 * and the Variables dialog aliases a mode's value with it, so both behave alike.
 */
defineOptions({ inheritAttrs: false })
const {
  createDefaultName = '',
  createNamePlaceholder = 'Variable name',
  createSubmitLabel = 'Create',
  derived = false,
  disabled = false,
  items,
  state,
  ui
} = defineProps<VariablePickerProps>()
const emit = defineEmits<{
  create: [name: string]
  detach: []
  /** The variable under the pointer or the keys, for the owner to preview. */
  highlight: [id: string | null]
  select: [id: string]
}>()
const open = defineModel<boolean>('open', { default: false })

const look = computed<BindingLook>(() => ({ state, derived, disabled, open: open.value }))
const classes = computed(() => useBindingFieldUI(look.value, ui))

const choices = computed<AppPickerItem[]>(() =>
  items.map((item) => ({ value: item.id, label: item.name, group: item.collection }))
)

/** A color variable's swatch, as a solid fill of its value; none for other variables. */
const swatches = computed(() => {
  const fills = new Map<string, Fill[]>()
  for (const { id, color } of items) {
    if (color) fills.set(id, [{ type: 'SOLID', visible: true, opacity: color.a, color }])
  }
  return fills
})

/** The footer's actions concern the field itself, so they end any variable's preview. */
const endPreview = () => emit('highlight', null)

function detach() {
  open.value = false
  emit('detach')
}
</script>

<template>
  <span data-slot="anchor" class="inline-flex shrink-0 items-center">
    <AppPicker
      v-model:open="open"
      v-bind="{ searchPlaceholder, emptyLabel, closeLabel, selected, side }"
      density="compact"
      :items="choices"
      :heading="triggerLabel"
      :tooltip="triggerLabel"
      @highlight="emit('highlight', $event)"
      @select="emit('select', $event)"
    >
      <template #trigger>
        <BindingTrigger v-bind="{ ...$attrs, ...look }" :label="triggerLabel" :ui="ui" />
      </template>
      <template #leading="{ item }">
        <FillSwatch
          v-for="fill in swatches.get(item.value) ?? []"
          :key="item.value"
          :fill="fill"
          :ui="{ root: 'size-3.5 shrink-0 rounded-sm' }"
        />
        <icon-hugeicons-diamond v-if="!swatches.has(item.value)" class="size-3.5 text-component" />
      </template>
      <template #footer>
        <AppButton
          v-if="state !== 'unbound'"
          class="w-full justify-start"
          data-slot="action"
          size="xs"
          @click="detach"
          @pointerenter="endPreview"
        >
          <template #leading><icon-hugeicons-unlink-01 class="size-3" /></template>
          {{ detachLabel }}
        </AppButton>
        <!-- Closing the picker leaves a half-typed name behind. -->
        <CreateVariable
          v-if="createLabel"
          :key="String(open)"
          :classes="classes"
          :label="createLabel"
          :placeholder="createNamePlaceholder"
          :submit-label="createSubmitLabel"
          :default-name="createDefaultName"
          @pointerenter="endPreview"
          @start="endPreview"
          @create="emit('create', $event)"
        />
      </template>
    </AppPicker>
  </span>
</template>
