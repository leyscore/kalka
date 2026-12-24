<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'

import AppInput from '@/components/ui/input/AppInput.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { useSlotClasses, type Restyled, type ThemeUI } from '@/components/ui/styles'
import theme, { presetNumberSizes } from '@/theme/input/preset-number'

/** The list's value for "Custom": a word, so it can never be mistaken for a preset number. */
const CUSTOM = 'custom'

/**
 * A number picked from a short list of presets, or typed in when none fits. A value from the
 * owner that is not a preset opens the custom field by itself.
 */
defineOptions({ inheritAttrs: false })
const {
  class: className,
  customLabel,
  label,
  max,
  min,
  presets,
  ui
} = defineProps<
  Omit<Restyled<typeof theme>, 'ui'> & {
    /** Names both the list and the field. */
    label: string
    /** The values offered in the list. */
    presets: readonly number[]
    /** The list's last option, which opens a field for any whole number in range. */
    customLabel: string
    min: number
    max: number
    /** Shown under the field when a typed value falls outside `min` to `max`. */
    rangeMessage: string
    disabled?: boolean
    /** `select` and `field` replace the widths of the list and of the field. */
    ui?: ThemeUI<typeof theme> & Partial<typeof presetNumberSizes>
  }
>()
const widths = computed(() => ({
  select: ui?.select ?? presetNumberSizes.select,
  field: ui?.field ?? presetNumberSizes.field
}))
const emit = defineEmits<{ commit: [value: number] }>()
const value = defineModel<number>('number', { required: true })

const classes = useSlotClasses(
  tv(theme),
  () => ui,
  () => ({ slot: 'root', class: className })
)
const errorId = `${useId()}-range`
const field = useTemplateRef<{ focus: (options?: FocusOptions) => void }>('field')

const isPreset = (number: number) => presets.includes(number)
const custom = ref(!isPreset(value.value))
const draft = ref(String(value.value))
const outOfRange = ref(false)

const options = computed(() => [
  ...presets.map((preset) => ({ value: String(preset), label: String(preset) })),
  { value: CUSTOM, label: customLabel }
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
  outOfRange.value = !(Number.isInteger(number) && number >= min && number <= max)
  if (!outOfRange.value && number !== value.value) set(number)
}
</script>

<template>
  <div v-bind="$attrs" data-slot="root" :class="classes.root">
    <div :class="classes.row">
      <AppSelect
        v-model="choice"
        :label="label"
        :options="options"
        :ui="{ trigger: widths.select }"
        :disabled="disabled"
      />
      <AppInput
        v-if="custom"
        ref="field"
        v-model="draft"
        v-bind="{ type: 'number', step: 1, min, max, disabled }"
        :class="widths.field"
        :state="outOfRange ? 'invalid' : 'idle'"
        :aria-label="`${label}: ${customLabel}`"
        :aria-describedby="outOfRange ? errorId : undefined"
        :aria-invalid="outOfRange"
        @blur="commitDraft"
        @enter="commitDraft"
      />
    </div>
    <p v-if="outOfRange" :id="errorId" role="alert" :class="classes.error">
      {{ rangeMessage }}
    </p>
  </div>
</template>
