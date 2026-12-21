<script setup lang="ts">
import { compact } from 'es-toolkit/array'
import { computed, useId } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { settingsField } from '@/theme/settings/form'

/**
 * A field's name above its control, and under it what is wrong, then a hint. The slot hands the
 * control what ties it to them: its id, its invalid state and what describes it.
 */
defineOptions({ inheritAttrs: false })
const { label, inputId, clearLabel, hint, error } = defineProps<{
  label: string
  /** The control's id when something else needs to know it. */
  inputId?: string
  /** Offers to empty the field; the component's own attributes go to that button. */
  clearLabel?: string
  hint?: string
  error?: string
}>()
const emit = defineEmits<{ clear: []; blur: [] }>()

const ui = settingsField()
const ownId = useId()
const id = computed(() => inputId || ownId)
const errorId = computed(() => (error ? `${id.value}-error` : undefined))
const hintId = computed(() => (hint ? `${id.value}-hint` : undefined))
const control = computed(() => ({
  id: id.value,
  state: error ? ('invalid' as const) : ('idle' as const),
  'aria-invalid': errorId.value !== undefined,
  'aria-describedby': compact([errorId.value, hintId.value]).join(' ') || undefined
}))
</script>

<template>
  <div :class="ui.root()" @focusout="emit('blur')">
    <div :class="ui.header()">
      <label :for="id" :class="ui.label()">{{ label }}</label>
      <AppButton
        v-if="clearLabel"
        v-bind="$attrs"
        color="neutral"
        variant="link"
        size="xs"
        @click="emit('clear')"
      >
        {{ clearLabel }}
      </AppButton>
    </div>
    <slot :control="control" />
    <p v-if="error" :id="errorId" :class="ui.error()" role="alert">{{ error }}</p>
    <p v-if="hint" :id="hintId" :class="ui.hint()">{{ hint }}</p>
    <slot name="hint" />
  </div>
</template>
