<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import type { Fill } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import AppPicker, { type AppPickerItem } from '@/components/ui/select/AppPicker.vue'
import { useSlotClasses } from '@/components/ui/styles'

import BindingTrigger from './BindingTrigger.vue'
import NewVariableForm from './NewVariableForm.vue'
import type { VariablePickerItem, VariablePickerProps } from './picker'
import { bindingField } from './ui'

/**
 * Chooses the variable a value is bound to. The properties panel binds a layer's field with it
 * and the variables page aliases a mode's value with it, so both behave alike.
 */
defineOptions({ inheritAttrs: false })
const {
  closeLabel,
  createDefaultName = '',
  createLabel,
  createNamePlaceholder = 'Variable name',
  createSubmitLabel = 'Create',
  derived = false,
  detachLabel,
  disabled = false,
  emptyLabel,
  items,
  searchPlaceholder,
  selected,
  side,
  state,
  triggerLabel,
  ui
} = defineProps<VariablePickerProps>()
const open = defineModel<boolean>('open', { default: false })
/** `highlight` is the variable under the pointer or the keys, for the owner to preview. */
const emit = defineEmits<{
  select: [id: string]
  highlight: [id: string | null]
  detach: []
  create: [name: string]
}>()

const { common } = useI18n()
const classes = useSlotClasses(
  () => bindingField({ state, open: open.value, disabled, derived }),
  () => ui
)
const options = computed<AppPickerItem[]>(() =>
  items.map(({ id, name, collection }) => ({ value: id, label: name, group: collection }))
)
/** A color variable's value as the one solid paint of its swatch; other variables have none. */
const swatches = computed(() => {
  const paint = ({ color }: VariablePickerItem): Fill[] =>
    color ? [{ type: 'SOLID', visible: true, opacity: color.a, color }] : []
  return new Map(items.map((item) => [item.id, paint(item)]))
})

const creating = ref(false)
watch(open, () => {
  creating.value = false
})

/** The actions under the list concern the field itself, so they end any variable's preview. */
const endPreview = () => emit('highlight', null)

function startCreating() {
  endPreview()
  creating.value = true
}

function detach() {
  emit('detach')
  open.value = false
}
</script>

<template>
  <span data-slot="anchor" class="inline-flex shrink-0 items-center">
    <AppPicker
      v-model:open="open"
      density="compact"
      :items="options"
      :selected="selected"
      :heading="triggerLabel"
      :tooltip="triggerLabel"
      :search-placeholder="searchPlaceholder"
      :empty-label="emptyLabel"
      :close-label="closeLabel ?? common.close"
      :side="side"
      @select="emit('select', $event)"
      @highlight="emit('highlight', $event)"
    >
      <template #trigger>
        <BindingTrigger
          v-bind="$attrs"
          :label="triggerLabel"
          :state="state"
          :open="open"
          :disabled="disabled"
          :derived="derived"
          :ui="ui"
        />
      </template>
      <template #leading="{ item }">
        <FillSwatch
          v-for="(fill, index) in swatches.get(item.value)"
          :key="index"
          :fill="fill"
          :ui="{ root: 'size-3.5 shrink-0 rounded-sm' }"
        />
        <icon-hugeicons-diamond
          v-if="!swatches.get(item.value)?.length"
          class="size-3.5 text-component"
        />
      </template>
      <template #footer>
        <AppButton
          v-if="state !== 'unbound'"
          size="xs"
          data-slot="action"
          class="w-full justify-start"
          @pointerenter="endPreview"
          @click="detach"
        >
          <template #leading><icon-hugeicons-unlink-01 class="size-3" /></template>
          {{ detachLabel }}
        </AppButton>
        <NewVariableForm
          v-if="creating"
          :class="classes.createForm"
          :field-class="classes.createInput"
          :default-name="createDefaultName"
          :placeholder="createNamePlaceholder"
          :submit-label="createSubmitLabel"
          @create="emit('create', $event)"
          @cancel="creating = false"
        />
        <AppButton
          v-else-if="createLabel"
          size="xs"
          data-slot="action"
          class="w-full justify-start"
          @pointerenter="endPreview"
          @click="startCreating"
        >
          <template #leading><icon-hugeicons-plus class="size-3" /></template>
          <span class="min-w-0 flex-1 truncate text-left">{{ createLabel }}</span>
        </AppButton>
      </template>
    </AppPicker>
  </span>
</template>
