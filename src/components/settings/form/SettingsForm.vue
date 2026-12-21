<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue'

import { useCommonMessages } from '@kalka/vue'

import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { settingsFill } from '@/theme/settings/layout'

/**
 * An editor that takes over a Settings page: its fields scroll above Cancel and Save. The page
 * shows what is invalid, so the browser's own validation stays out of the way.
 */
defineOptions({ inheritAttrs: false })
const { busy, testing, saveLabel } = defineProps<{
  /** Something is running: the form cannot be left or saved meanwhile. */
  busy: boolean
  /** What runs is a test of the connection, so Save does not claim to be working. */
  testing?: boolean
  saveLabel?: string
}>()
const emit = defineEmits<{ save: []; cancel: [] }>()
const common = useCommonMessages()
const form = useTemplateRef<HTMLFormElement>('form')

/** Moves to the first field in error, once the errors are on screen. */
async function focusInvalid(): Promise<void> {
  await nextTick()
  form.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
}
defineExpose({ focusInvalid })
</script>

<template>
  <form
    ref="form"
    :class="settingsFill"
    :aria-busy="busy"
    novalidate
    @submit.prevent="emit('save')"
  >
    <SettingsPage v-bind="$attrs">
      <slot />
      <template #footer>
        <slot name="remove" />
        <AppButton class="ml-auto" :disabled="busy" @click="emit('cancel')">
          {{ common.cancel }}
        </AppButton>
        <AppButton
          type="submit"
          color="primary"
          variant="solid"
          :loading="busy && !testing"
          :disabled="busy"
        >
          {{ saveLabel ?? common.save }}
        </AppButton>
      </template>
    </SettingsPage>
  </form>
</template>
