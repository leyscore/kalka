<script setup lang="ts">
import { useClipboard } from '@vueuse/core'
import { ToastClose, ToastDescription, ToastRoot, ToastTitle } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { useSlotClasses } from '@/components/ui/styles'
import theme from '@/theme/feedback/toast'

import AppProgress from './AppProgress.vue'
import { toastProgressState, type ToastProps } from './toast'

const {
  actions = [],
  copyable = false,
  count = 1,
  progress = null,
  variant = 'default',
  closeLabel,
  copiedLabel,
  copyLabel,
  duration,
  heading,
  message,
  progressLabel,
  ui
} = defineProps<ToastProps>()
const emit = defineEmits<{ close: []; action: [index: number] }>()

const state = computed(() => toastProgressState(progress))
const toast = tv(theme)
const classes = useSlotClasses(
  () => toast({ tone: variant, progress: state.value, titled: Boolean(heading) }),
  () => ui
)

/** A toast with a main action offers something, so it shows a spark rather than a tick. */
const offers = computed(() => actions.some((action) => action.primary))
/** Anything that asks for an answer can also be turned down with the close button. */
const closable = computed(() => copyable || actions.length > 0)
const icon = computed(() => {
  if (state.value !== 'none') return 'working'
  if (variant !== 'default') return 'warning'
  return offers.value ? 'offer' : 'done'
})

const { copy, copied } = useClipboard({ copiedDuring: 1500 })
const copyText = computed(() => (heading ? `${heading}\n${message}` : message))
const copyName = computed(() => (copied.value ? copiedLabel : copyLabel))

function closed(open: boolean) {
  if (!open) emit('close')
}
</script>

<template>
  <!-- Reka keeps a running dismissal timer when the duration turns to 0, so switching between a
       timed and a persistent toast remounts it: work that resumes must not expire. -->
  <ToastRoot
    :key="duration === 0 ? 'persistent' : 'timed'"
    data-slot="toast"
    :duration="duration"
    :data-tone="variant"
    :data-progress="state"
    :class="classes.root"
    @update:open="closed"
  >
    <div :class="classes.header">
      <icon-hugeicons-loading-03
        v-if="icon === 'working'"
        aria-hidden="true"
        :class="classes.icon"
      />
      <icon-hugeicons-sparkles
        v-else-if="icon === 'offer'"
        aria-hidden="true"
        :class="classes.icon"
      />
      <icon-hugeicons-check v-else-if="icon === 'done'" aria-hidden="true" :class="classes.icon" />
      <icon-hugeicons-triangle-alert v-else aria-hidden="true" :class="classes.icon" />
      <div data-slot="toast-content" :class="classes.content">
        <ToastTitle v-if="heading" :class="classes.title">{{ heading }}</ToastTitle>
        <ToastDescription :class="classes.message">
          {{ message }}<span v-if="count > 1" :class="classes.count">×{{ count }}</span>
        </ToastDescription>
        <AppProgress
          v-if="progress"
          :amount="progress"
          :label="progressLabel"
          :aria-label="progressLabel ?? message"
          tone="current"
          :class="classes.progress"
        />
        <slot />
      </div>
      <Tip v-if="copyable" :label="copyName">
        <button
          type="button"
          data-slot="toast-copy"
          :aria-label="copyName"
          :class="classes.control"
          @click="copy(copyText)"
        >
          <icon-hugeicons-check v-if="copied" class="size-3" aria-hidden="true" />
          <icon-hugeicons-copy v-else class="size-3" aria-hidden="true" />
        </button>
      </Tip>
      <ToastClose
        v-if="closable"
        data-slot="toast-close"
        :aria-label="closeLabel"
        :class="classes.control"
      >
        <icon-hugeicons-x class="size-3" aria-hidden="true" />
      </ToastClose>
    </div>
    <div v-if="actions.length > 0" data-slot="toast-actions" :class="classes.actions">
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
