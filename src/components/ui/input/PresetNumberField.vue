<script lang="ts">
import type { HTMLAttributes } from 'vue'

import type { ThemeUI } from '@/components/ui/styles'
import type { PresetNumberTheme } from '@/theme/input/preset-number'

export type PresetNumberUI = ThemeUI<PresetNumberTheme> & {
  /** Widths handed to the select and to the custom field. */
  select?: string
  field?: string
}

export interface PresetNumberFieldProps {
  /** The values offered in the list. */
  presets: readonly number[]
  min: number
  max: number
  /** Names both the list and the custom field. */
  label: string
  /** The list's last option, which opens a field for any whole number in range. */
  customLabel: string
  /** Shown under the field when a custom value falls outside `min` to `max`. */
  rangeMessage: string
  disabled?: boolean
  class?: HTMLAttributes['class']
  ui?: PresetNumberUI
}
</script>

<script setup lang="ts">
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'

import AppInput from '@/components/ui/input/AppInput.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { useSlotClasses } from '@/components/ui/styles'
import { presetNumber, presetNumberSizes } from '@/theme/input/preset-number'

/** The list's value for "Custom": a word, so it can never be mistaken for a preset number. */
const CUSTOM = 'custom'

/**
 * A number picked from a short list of presets, or typed in when none fits. A value from the
 * owner that is not a preset opens the custom field by itself.
 */
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<PresetNumberFieldProps>(), { disabled: false })
const emit = defineEmits<{ commit: [value: number] }>()
const value = defineModel<number>('number', { required: true })

const classes = useSlotClasses(
  presetNumber,
  () => props.ui,
  () => ({ slot: 'root', class: props.class })
)
const errorId = `${useId()}-range`
const field = useTemplateRef<{ focus: (options?: FocusOptions) => void }>('field')

const isPreset = (number: number) => props.presets.includes(number)
const custom = ref(!isPreset(value.value))
const draft = ref(String(value.value))
const outOfRange = ref(false)

const options = computed(() => [
  ...props.presets.map((preset) => ({ value: String(preset), label: String(preset) })),
  { value: CUSTOM, label: props.customLabel }
])

function set(number: number) {
  value.value = number
  emit('commit', number)
}

const choice = computed({
  get: () => (custom.value ? CUSTOM : String(value.value)),
  set: (picked: string) => {
    outOfRange.value = false
    if (picked === CUSTOM) {
      custom.value = true
      draft.value = String(value.value)
      void nextTick(() => field.value?.focus())
      return
    }
    const number = Number(picked)
    if (!Number.isFinite(number)) return
    custom.value = false
    set(number)
  }
})

// The field follows the model both ways: a preset arriving closes it, any other value opens it.
watch(value, (number) => {
  custom.value = !isPreset(number)
  outOfRange.value = false
  draft.value = String(number)
})

function commitDraft() {
  const number = Number(draft.value)
  outOfRange.value = !(Number.isInteger(number) && number >= props.min && number <= props.max)
  if (!outOfRange.value && number !== value.value) set(number)
}
</script>

<template>
  <div v-bind="$attrs" data-slot="root" :class="classes.root">
    <div :class="classes.row">
      <AppSelect
        v-model="choice"
        :options="options"
        :label="props.label"
        :disabled="props.disabled"
        :ui="{ trigger: props.ui?.select ?? presetNumberSizes.select }"
      />
      <AppInput
        v-if="custom"
        ref="field"
        v-model="draft"
        type="number"
        :min="props.min"
        :max="props.max"
        :step="1"
        :disabled="props.disabled"
        :aria-label="`${props.label}: ${props.customLabel}`"
        :aria-invalid="outOfRange"
        :aria-describedby="outOfRange ? errorId : undefined"
        :state="outOfRange ? 'invalid' : 'idle'"
        :class="props.ui?.field ?? presetNumberSizes.field"
        @enter="commitDraft"
        @blur="commitDraft"
      />
    </div>
    <p v-if="outOfRange" :id="errorId" role="alert" :class="classes.error">
      {{ props.rangeMessage }}
    </p>
  </div>
</template>
