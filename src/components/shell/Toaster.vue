<script setup lang="ts">
import { ToastProvider, ToastViewport } from 'reka-ui'

import { useI18n } from '@kalka/vue'

import { toast, toastDuration, type ToastAction } from '@/app/shell/ui'
import AppToast from '@/components/ui/feedback/AppToast.vue'
import { toasterTheme } from '@/theme/shell/toaster'

const { toasts, host } = toast
const { common, settings } = useI18n()

/** An action, such as Undo, does its work once: the toast offering it then goes. */
function runAction(id: number, actions: ToastAction[], index: number) {
  const action = actions.at(index)
  if (action) toast.act(id, action)
}
</script>

<template>
  <ToastProvider swipe-direction="up">
    <AppToast
      v-for="{ id, ...entry } in toasts"
      :key="id"
      v-bind="entry"
      :duration="toastDuration(entry)"
      :copyable="entry.variant !== 'default'"
      :copy-label="common.copyMessage"
      :copied-label="common.copiedExclamation"
      :close-label="common.close"
      @close="toast.remove(id)"
      @action="(index) => runAction(id, entry.actions, index)"
    />
    <Teleport :to="host ?? 'body'">
      <ToastViewport
        :label="`${settings.notifications} (F8)`"
        data-slot="toast-viewport"
        :class="toasterTheme({ place: host ? 'canvas' : 'window' })"
      />
    </Teleport>
  </ToastProvider>
</template>
