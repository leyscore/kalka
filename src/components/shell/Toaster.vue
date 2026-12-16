<script setup lang="ts">
import { ToastProvider, ToastViewport } from 'reka-ui'

import { useI18n } from '@kalka/vue'

import { toast, toastDuration, type Toast } from '@/app/shell/ui'
import AppToast from '@/components/ui/feedback/AppToast.vue'

const { common, settings } = useI18n()

/** An action, such as Undo, does its work once: the toast offering it then goes. */
function runAction(entry: Toast, index: number) {
  const action = entry.actions.at(index)
  if (action) toast.act(entry.id, action)
}
</script>

<template>
  <ToastProvider swipe-direction="up">
    <AppToast
      v-for="t in toast.toasts.value"
      :key="t.id"
      :heading="t.heading"
      :message="t.message"
      :variant="t.variant"
      :count="t.count"
      :progress="t.progress"
      :progress-label="t.progressLabel"
      :actions="t.actions"
      :duration="toastDuration(t)"
      :copyable="t.variant !== 'default'"
      :copy-label="common.copyMessage"
      :copied-label="common.copiedExclamation"
      :close-label="common.close"
      @close="toast.remove(t.id)"
      @action="(index) => runAction(t, index)"
    />
    <!-- In a document, notifications join the column of notices at the top of the canvas;
         elsewhere they take the top centre of the window. -->
    <Teleport :to="toast.host.value ?? 'body'">
      <ToastViewport
        :label="`${settings.notifications} (F8)`"
        data-slot="toast-viewport"
        :class="
          toast.host.value
            ? 'flex w-full flex-col-reverse items-center gap-2 empty:hidden'
            : 'fixed inset-x-0 top-12 z-[9999] mx-auto flex w-80 max-w-full flex-col-reverse items-center gap-2'
        "
      />
    </Teleport>
  </ToastProvider>
</template>
