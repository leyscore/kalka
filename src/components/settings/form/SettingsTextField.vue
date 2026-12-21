<script setup lang="ts">
import { useTemplateRef } from 'vue'

import AppInput from '@/components/ui/input/AppInput.vue'

import SettingsField from './SettingsField.vue'

/** A field whose control is one line of text; attributes such as a placeholder go to that line. */
defineOptions({ inheritAttrs: false })
const { label, inputId, clearLabel, hint, error } = defineProps<{
  label: string
  inputId?: string
  clearLabel?: string
  hint?: string
  error?: string
}>()
const text = defineModel<string>({ required: true })
const emit = defineEmits<{ clear: []; blur: [] }>()
const input = useTemplateRef('input')
defineExpose({ focus: (options?: FocusOptions) => input.value?.focus(options) })
</script>

<template>
  <SettingsField
    :label="label"
    :input-id="inputId"
    :clear-label="clearLabel"
    data-test-id="provider-settings-clear-key"
    :hint="hint"
    :error="error"
    @clear="emit('clear')"
    @blur="emit('blur')"
  >
    <template #default="{ control }">
      <AppInput
        ref="input"
        size="sm"
        v-bind="{ ...$attrs, ...control }"
        :model-value="text"
        :aria-label="label"
        @update:model-value="text = String($event)"
      />
    </template>
    <template #hint><slot name="hint" /></template>
  </SettingsField>
</template>
