<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'

import type { Fill } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import AppPicker, { type AppPickerItem } from '@/components/ui/select/AppPicker.vue'

import BindingTrigger from './BindingTrigger.vue'
import type { VariablePickerProps } from './picker'
import { useBindingFieldUI } from './ui'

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
  closeLabel,
  createLabel,
  detachLabel,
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
const classes = computed(() =>
  useBindingFieldUI({ state: state, open: open.value, disabled: disabled, derived: derived }, ui)
)
const listed = computed<AppPickerItem[]>(() =>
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

const creating = ref(false)
const newName = ref('')
const nameField = useTemplateRef<HTMLInputElement>('nameField')
const nameGiven = computed(() => newName.value.trim() !== '')

function startCreating() {
  endPreview()
  newName.value = createDefaultName
  creating.value = true
  void nextTick(() => {
    nameField.value?.focus()
    nameField.value?.select()
  })
}

function create() {
  const name = newName.value.trim()
  if (name) emit('create', name)
}

function detach() {
  emit('detach')
  open.value = false
}

watch(open, (opened) => {
  if (!opened) creating.value = false
})
</script>

<template>
  <span data-slot="anchor" class="inline-flex shrink-0 items-center">
    <AppPicker
      v-model:open="open"
      :heading="triggerLabel"
      :items="listed"
      :selected="selected"
      density="compact"
      :search-placeholder="searchPlaceholder"
      :empty-label="emptyLabel"
      :close-label="closeLabel ?? common.close"
      :tooltip="triggerLabel"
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
          size="xs"
          data-slot="action"
          class="w-full justify-start"
          @pointerenter="endPreview"
          @click="detach"
        >
          <template #leading><icon-hugeicons-unlink-01 class="size-3" /></template>
          {{ detachLabel }}
        </AppButton>
        <form
          v-if="creating"
          data-slot="createForm"
          :class="classes.createForm"
          @submit.prevent="create"
          @keydown.esc.prevent.stop="creating = false"
        >
          <input
            ref="nameField"
            v-model="newName"
            data-slot="createInput"
            :placeholder="createNamePlaceholder"
            :class="classes.createInput"
          />
          <AppButton
            type="submit"
            size="xs"
            variant="soft"
            data-slot="createSubmit"
            :disabled="!nameGiven"
          >
            {{ createSubmitLabel }}
          </AppButton>
        </form>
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
