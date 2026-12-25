<script setup lang="ts">
import { computed, ref } from 'vue'

import { useCommonMessages } from '@kalka/vue'

import { useSettingsFormGuard } from '@/app/settings/navigation/use'
import {
  AppDialogActions,
  AppDialogBody,
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot
} from '@/components/ui/dialog'

/**
 * A key to paste, in a small window over the page it belongs to: one field is no reason to leave
 * the list. It opens as it mounts and says `done` once it is gone.
 */
const { heading, description, busy, dirty, save } = defineProps<{
  heading: string
  description?: string
  busy: boolean
  /** Holds a key, or the wish to forget one, that is not saved yet. */
  dirty: boolean
  /** Keeps the key; answers whether the window can close. */
  save: () => Promise<boolean>
}>()
const emit = defineEmits<{ done: [] }>()
defineSlots<{
  /** The field for the key. */
  default: () => unknown
  /** What went wrong while saving. */
  feedback?: () => unknown
}>()
const common = useCommonMessages()

const open = ref(true)
const close = () => (open.value = false)
useSettingsFormGuard({ dirty: computed(() => dirty), busy: computed(() => busy), cancel: close })

async function submit(): Promise<void> {
  if (await save()) close()
}

/** Dims the window it stands over too, which would be as bright as this one. */
const ui = { overlay: 'z-50 bg-black/40' }

/** The keyboard starts in the field rather than on the button that closes. */
function focusField(event: Event): void {
  const panel = event.target
  const field = panel instanceof HTMLElement ? panel.querySelector('input') : null
  if (!field) return
  event.preventDefault()
  field.focus()
}

/** A click beside the window never throws away a key that was just pasted. */
function holdKey(event: Event): void {
  if (dirty || busy) event.preventDefault()
}
</script>

<template>
  <AppDialogRoot
    :open="open"
    size="sm"
    :ui="ui"
    data-test-id="settings-key-dialog"
    @update:open="$event || busy || close()"
    @open-auto-focus="focusField"
    @interact-outside="holdKey"
    @close-auto-focus="emit('done')"
  >
    <AppDialogHeader :heading="heading" :description="description" :close-label="common.close" />
    <AppDialogBody>
      <form class="flex flex-col gap-3" :aria-busy="busy" novalidate @submit.prevent="submit">
        <fieldset :disabled="busy" class="min-w-0">
          <slot />
        </fieldset>
        <slot name="feedback" />
      </form>
    </AppDialogBody>
    <AppDialogFooter>
      <AppDialogActions :action="common.save" :busy="busy" :disabled="busy" @confirm="submit" />
    </AppDialogFooter>
  </AppDialogRoot>
</template>
