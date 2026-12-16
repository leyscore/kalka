<script setup lang="ts">
import { useClipboard } from '@vueuse/core'
import { ToastClose, ToastDescription, ToastRoot, ToastTitle } from 'reka-ui'
import { computed } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

import AppProgress from './AppProgress.vue'
import { toast as toastTheme, toastProgressState, type ToastProps } from './toast'

const {
  heading,
  message,
  variant = 'default',
  count = 1,
  progress = null,
  progressLabel,
  actions = [],
  duration,
  copyable = false,
  copyLabel,
  copiedLabel,
  closeLabel,
  ui
} = defineProps<ToastProps>()

const emit = defineEmits<{ close: []; action: [index: number] }>()
/** An offer can be turned down: it has a close button, as warnings and errors do. */
const closable = computed(() => copyable || actions.length > 0)
/** A notification with a main action offers something rather than reporting it done. */
const offer = computed(() => actions.some((action) => action.primary))

const { copy, copied } = useClipboard({ copiedDuring: 1500 })
const state = computed(() => toastProgressState(progress))
const styles = computed(() => {
  const theme = toastTheme({ tone: variant, progress: state.value, titled: Boolean(heading) })
  return {
    root: theme.root({ class: ui?.root }),
    icon: theme.icon({ class: ui?.icon }),
    content: theme.content({ class: ui?.content }),
    header: theme.header({ class: ui?.header }),
    title: theme.title({ class: ui?.title }),
    message: theme.message({ class: ui?.message }),
    actions: theme.actions({ class: ui?.actions }),
    count: theme.count({ class: ui?.count }),
    progress: theme.progress({ class: ui?.progress }),
    control: theme.control({ class: ui?.control })
  }
})
</script>

<template>
  <!-- Reka does not cancel an existing dismissal timer when duration becomes 0.
       Remount when switching lifetime policy so resumed work cannot expire. -->
  <ToastRoot
    :key="duration === 0 ? 'persistent' : 'timed'"
    data-slot="toast"
    :duration="duration"
    :class="styles.root"
    :data-tone="variant"
    :data-progress="state"
    @update:open="
      (open) => {
        if (!open) emit('close')
      }
    "
  >
    <div :class="styles.header">
      <icon-hugeicons-loading-03 v-if="state !== 'none'" :class="styles.icon" aria-hidden="true" />
      <icon-hugeicons-sparkles
        v-else-if="variant === 'default' && offer"
        :class="styles.icon"
        aria-hidden="true"
      />
      <icon-hugeicons-check
        v-else-if="variant === 'default'"
        :class="styles.icon"
        aria-hidden="true"
      />
      <icon-hugeicons-triangle-alert v-else :class="styles.icon" aria-hidden="true" />
      <div :class="styles.content" data-slot="toast-content">
        <ToastTitle v-if="heading" :class="styles.title">{{ heading }}</ToastTitle>
        <ToastDescription :class="styles.message">
          {{ message }}<span v-if="count > 1" :class="styles.count">×{{ count }}</span>
        </ToastDescription>
        <AppProgress
          v-if="progress"
          :amount="progress"
          :label="progressLabel"
          :aria-label="progressLabel ?? message"
          tone="current"
          :class="styles.progress"
        />
        <slot />
      </div>
      <Tip v-if="copyable" :label="copied ? copiedLabel : copyLabel">
        <button
          type="button"
          data-slot="toast-copy"
          :class="styles.control"
          :aria-label="copied ? copiedLabel : copyLabel"
          @click="copy(heading ? `${heading}\n${message}` : message)"
        >
          <icon-hugeicons-check v-if="copied" class="size-3" aria-hidden="true" />
          <icon-hugeicons-copy v-else class="size-3" aria-hidden="true" />
        </button>
      </Tip>
      <ToastClose
        v-if="closable"
        data-slot="toast-close"
        :class="styles.control"
        :aria-label="closeLabel"
      >
        <icon-hugeicons-x class="size-3" aria-hidden="true" />
      </ToastClose>
    </div>
    <div v-if="actions.length > 0" :class="styles.actions" data-slot="toast-actions">
      <AppButton
        v-for="(action, index) in actions"
        :key="action.label"
        size="sm"
        :color="action.primary ? 'primary' : 'neutral'"
        :variant="action.primary ? 'solid' : 'soft'"
        @click="emit('action', index)"
      >
        {{ action.label }}
      </AppButton>
    </div>
  </ToastRoot>
</template>
