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

const props = withDefaults(defineProps<ToastProps>(), {
  variant: 'default',
  count: 1,
  progress: null,
  actions: () => [],
  copyable: false
})
const emit = defineEmits<{ close: []; action: [index: number] }>()

const state = computed(() => toastProgressState(props.progress))
const toast = tv(theme)
const classes = useSlotClasses(
  () => toast({ tone: props.variant, progress: state.value, titled: Boolean(props.heading) }),
  () => props.ui
)

/** A toast with a main action offers something, so it shows a spark rather than a tick. */
const offers = computed(() => props.actions.some((action) => action.primary))
/** Anything that asks for an answer can also be turned down with the close button. */
const closable = computed(() => props.copyable || props.actions.length > 0)
const icon = computed(() => {
  if (state.value !== 'none') return 'working'
  if (props.variant !== 'default') return 'warning'
  return offers.value ? 'offer' : 'done'
})

const { copy, copied } = useClipboard({ copiedDuring: 1500 })
const copyText = computed(() =>
  props.heading ? `${props.heading}\n${props.message}` : props.message
)
const copyName = computed(() => (copied.value ? props.copiedLabel : props.copyLabel))

function closed(open: boolean) {
  if (!open) emit('close')
}
</script>

<template>
  <!-- Reka keeps a running dismissal timer when the duration turns to 0, so switching between a
       timed and a persistent toast remounts it: work that resumes must not expire. -->
  <ToastRoot
    :key="props.duration === 0 ? 'persistent' : 'timed'"
    data-slot="toast"
    :duration="props.duration"
    :data-tone="props.variant"
    :data-progress="state"
    :class="classes.root"
    @update:open="closed"
  >
    <div :class="classes.header">
      <icon-hugeicons-loading-03 v-if="icon === 'working'" aria-hidden="true" :class="classes.icon" />
      <icon-hugeicons-sparkles v-else-if="icon === 'offer'" aria-hidden="true" :class="classes.icon" />
      <icon-hugeicons-check v-else-if="icon === 'done'" aria-hidden="true" :class="classes.icon" />
      <icon-hugeicons-triangle-alert v-else aria-hidden="true" :class="classes.icon" />
      <div data-slot="toast-content" :class="classes.content">
        <ToastTitle v-if="props.heading" :class="classes.title">{{ props.heading }}</ToastTitle>
        <ToastDescription :class="classes.message">
          {{ props.message
          }}<span v-if="props.count > 1" :class="classes.count">×{{ props.count }}</span>
        </ToastDescription>
        <AppProgress
          v-if="props.progress"
          :amount="props.progress"
          :label="props.progressLabel"
          :aria-label="props.progressLabel ?? props.message"
          tone="current"
          :class="classes.progress"
        />
        <slot />
      </div>
      <Tip v-if="props.copyable" :label="copyName">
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
        :aria-label="props.closeLabel"
        :class="classes.control"
      >
        <icon-hugeicons-x class="size-3" aria-hidden="true" />
      </ToastClose>
    </div>
    <div v-if="props.actions.length > 0" data-slot="toast-actions" :class="classes.actions">
      <AppButton
        v-for="(action, index) in props.actions"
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
