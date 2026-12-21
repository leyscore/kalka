<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import SettingsLink from '@/components/settings/layout/SettingsLink.vue'

import SettingsTextField from './SettingsTextField.vue'

/**
 * A secret to paste. One already saved is never shown: the field says it is there, takes a new
 * one in its place, and offers to forget it.
 */
defineOptions({ inheritAttrs: false })
const {
  label,
  saved,
  keepSaved = false,
  savedHint,
  hint,
  placeholder,
  keyURL,
  error
} = defineProps<{
  label: string
  saved: boolean
  /** The saved secret can only be replaced here, not forgotten. */
  keepSaved?: boolean
  /** Replaces the usual words about a saved secret. */
  savedHint?: string
  /** What to know while nothing is saved. */
  hint?: string
  placeholder?: string
  /** Where the service hands out its keys. */
  keyURL?: string
  error?: string
}>()
const secret = defineModel<string>({ required: true })
const emit = defineEmits<{ clear: []; blur: [] }>()

const { common, credentials, settings } = useI18n()
const words = computed(() =>
  saved
    ? {
        hint: savedHint ?? settings.value.savedCredentialHint,
        placeholder: credentials.value.savedReplace
      }
    : { hint, placeholder }
)
</script>

<template>
  <SettingsTextField
    v-model="secret"
    type="password"
    data-test-id="provider-settings-api-key"
    v-bind="$attrs"
    :label="label"
    :placeholder="words.placeholder"
    :hint="words.hint"
    :error="error"
    :clear-label="saved && !keepSaved ? common.clear : undefined"
    @clear="emit('clear')"
    @blur="emit('blur')"
  >
    <template #hint>
      <SettingsLink v-if="keyURL" :href="keyURL">{{ credentials.getAPIKey }}</SettingsLink>
    </template>
  </SettingsTextField>
</template>
