import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ToastProvider, ToastViewport } from 'reka-ui'
import { computed, ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'

import AppToast from './AppToast.vue'
import { progressPercent, type ProgressAmount } from './progress'
import type { ToastProps } from './toast'

/** Labels the warning and error toasts share for their copy and close buttons. */
const DISMISSIBLE = {
  copyable: true,
  copyLabel: 'Copy message',
  copiedLabel: 'Copied',
  closeLabel: 'Close'
}

const mebibytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`

const meta = {
  title: 'Design System/Feedback/Toast',
  component: AppToast,
  // A toast renders only inside a provider, and lands in its viewport at the top of the window.
  decorators: [
    () => ({
      components: { ToastProvider, ToastViewport },
      template: `
        <ToastProvider swipe-direction="up">
          <story />
          <ToastViewport class="fixed top-2 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-1.5" />
        </ToastProvider>
      `
    })
  ],
  // A duration of 0 keeps static stories on screen while someone reads them.
  args: { message: 'Frame copied as HTML', duration: 0 },
  render: (args) => ({
    components: { AppToast },
    setup: () => ({ args }),
    template: '<AppToast v-bind="args" />'
  })
} satisfies Meta<ToastProps>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Warning: Story = {
  args: {
    ...DISMISSIBLE,
    variant: 'warning',
    message: 'The sync server is unreachable. Edits wait on this device.'
  }
}

export const Error: Story = {
  args: { ...DISMISSIBLE, variant: 'error', message: 'Could not open “Landing page (final).fig”.' }
}

export const WithAction: Story = {
  args: {
    message: 'Design file moved to Trash.',
    actions: [{ label: 'Undo' }],
    closeLabel: 'Close'
  }
}

export const ErrorWithAction: Story = {
  args: {
    ...DISMISSIBLE,
    variant: 'error',
    message: 'The model provider refused the key. Replace it in Settings.',
    actions: [{ label: 'Open settings', primary: true }]
  }
}

/** An offer: a title, a main action and a quiet second one. Only the main action stays in the bell. */
export const OfferWithTitle: Story = {
  args: {
    heading: 'Design system ready',
    message: '9 colors, 5 text styles and 4 components are on the System page.',
    actions: [{ label: 'Use for new designs', primary: true }, { label: 'Undo' }],
    closeLabel: 'Close'
  }
}

/** The same message arriving again counts up instead of stacking. */
export const RepeatedMessage: Story = {
  args: { ...DISMISSIBLE, variant: 'warning', message: 'A collaborator went offline', count: 3 }
}

export const DownloadProgress: Story = {
  args: {
    message: 'Downloading the update',
    progress: { value: 10_100_000, max: 24_000_000 },
    progressLabel: '42% · 9.6 MiB of 22.9 MiB'
  }
}

export const DownloadProgressUnknownTotal: Story = {
  args: {
    message: 'Downloading the update',
    progress: { value: 4_400_000 },
    progressLabel: '4.2 MiB downloaded'
  }
}

/**
 * A download driven by buttons: progress keeps the toast open, a lost total turns the bar
 * indeterminate, and clearing progress hands the toast back to its 3 second timer.
 */
export const ProgressLifecycle: Story = {
  render: () => ({
    components: { AppButton, AppToast },
    setup() {
      const total = 24_000_000
      const done = ref(0)
      const knownTotal = ref(true)
      const reporting = ref(true)

      const progress = computed<ProgressAmount | null>(() => {
        if (!reporting.value) return null
        return knownTotal.value ? { value: done.value, max: total } : { value: done.value }
      })
      const progressLabel = computed(() => {
        const percent = progressPercent(progress.value)
        return percent === null
          ? `${mebibytes(done.value)} downloaded`
          : `${percent}% · ${mebibytes(done.value)} of ${mebibytes(total)}`
      })

      return {
        progress,
        progressLabel,
        duration: computed(() => (progress.value ? 0 : 3000)),
        advance: () => (done.value = Math.min(total, done.value + total / 8)),
        reset: () => {
          done.value = 0
          knownTotal.value = true
          reporting.value = true
        },
        loseTotal: () => (knownTotal.value = false),
        stop: () => (reporting.value = false)
      }
    },
    template: `
      <div class="mt-24 flex flex-wrap items-center gap-2">
        <AppButton @click="advance">Advance download</AppButton>
        <AppButton @click="reset">Reset</AppButton>
        <AppButton @click="loseTotal">Unknown total</AppButton>
        <AppButton @click="stop">Clear progress</AppButton>
      </div>
      <AppToast
        message="Downloading the update"
        :progress="progress"
        :progress-label="progressLabel"
        :duration="duration"
      />
    `
  })
}
