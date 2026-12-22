<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'

import { colorToCSS, tryParseColor } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'
import { useStateMessages } from '@kalka/vue'

import { propertyName } from '@/app/editor/page-states/names'
import { typedValue, valueToType } from '@/app/editor/page-states/properties'
import ColorInput from '@/components/ColorPicker/ColorInput.vue'
import DraftField from '@/components/properties/fields/DraftField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { pageStates } from '@/theme/panel/page-states'

/** A property a layer has in one of its states: a color, or its value as CSS writes it. */
const { name, required, value } = defineProps<{
  name: string
  value: string
  /** The state is nothing without it, so it can only be changed. */
  required: boolean
}>()
const emit = defineEmits<{
  /** A color still being picked. */
  draft: [value: string]
  change: [value: string]
  remove: []
}>()

const texts = useStateMessages()
const theme = pageStates()
const label = computed(() => propertyName(name, texts.value))

const isColor = computed(() => name === 'background' || name.endsWith('color'))
const picked = ref<Color | null>(null)
const color = computed(() => picked.value ?? (isColor.value ? tryParseColor(value) : null))
let isPicking = false

function pick(next: Color): void {
  if (isPicking) {
    picked.value = next
    emit('draft', colorToCSS(next))
  } else emit('change', colorToCSS(next))
}

function settle(): void {
  isPicking = false
  const last = picked.value
  picked.value = null
  if (last) emit('change', colorToCSS(last))
}

function onOpenChange(open: boolean): void {
  if (open) isPicking = true
  else settle()
}
onBeforeUnmount(settle)

function accept(entry: string): boolean {
  if (entry.trim() === '') return false
  const next = typedValue(name, entry)
  if (next !== value) emit('change', next)
  return true
}
</script>

<template>
  <div :class="theme.value()" :data-state-property="name">
    <Tip :label="name">
      <span :class="theme.label()">{{ label }}</span>
    </Tip>
    <ColorInput v-if="color" editable :color @update="pick" @open-change="onOpenChange" />
    <DraftField v-else :value="valueToType(name, value)" :label :accept class="font-mono" />
    <IconButton
      v-if="!required"
      :label="texts.remove({ name: label })"
      :class="theme.remove()"
      data-test-id="state-value-remove"
      @click="emit('remove')"
    >
      <icon-hugeicons-minus class="size-3.5" />
    </IconButton>
  </div>
</template>
