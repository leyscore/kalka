import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ToastProvider, ToastViewport } from 'reka-ui'
import { computed, ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { stage } from '@/components/ui/story'

import AppToast from './AppToast.vue'
import { progressPercent, type ProgressAmount } from './progress'
import type { ToastProps } from './toast'

/** Toasts land in the viewport of the provider around them, at the top of the window. */
const VIEWPORT =
  '<ToastViewport class="fixed top-2 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-1.5" />'

export default {
  title: 'Design System/Feedback/Toast',
  decorators: [
    stage(
      { ToastProvider, ToastViewport },
      `<ToastProvider swipe-direction="up"><story />${VIEWPORT}</ToastProvider>`
    )
  ]
} satisfies Meta

/** One toast that stays on screen while someone reads the story. */
function still(toast: ToastProps): StoryObj {
  return {
    render: stage({ AppToast }, '<AppToast v-bind="toast" />', () => ({
      toast: { duration: 0, closeLabel: 'Close', ...toast }
    }))
  }
}

/** A warning or an error, whose text can be copied to ask someone about it. */
function trouble(variant: 'warning' | 'error', message: string, more?: Partial<ToastProps>) {
  const copying = { copyable: true, copyLabel: 'Copy message', copiedLabel: 'Copied' }
  return still({ variant, message, ...copying, ...more })
}

export const Default = still({ message: 'Frame copied as HTML' })

export const Warning = trouble(
  'warning',
  'The sync server is unreachable. Edits wait on this device.'
)

export const Error = trouble('error', 'Could not open “Landing page (final).fig”.')

export const WithAction = still({
  message: 'Design file moved to Trash.',
  actions: [{ label: 'Undo' }]
})

export const ErrorWithAction = trouble(
  'error',
  'The model provider refused the key. Replace it in Settings.',
  { actions: [{ label: 'Open settings', primary: true }] }
)

/** An offer: a title, a main action and a quiet second one. Only the main action stays in the bell. */
export const OfferWithTitle = still({
  heading: 'Design system ready',
  message: '9 colors, 5 text styles and 4 components are on the System page.',
  actions: [{ label: 'Use for new designs', primary: true }, { label: 'Undo' }]
})

/** The same message arriving again counts up instead of stacking. */
export const RepeatedMessage = trouble('warning', 'A collaborator went offline', { count: 3 })

const TOTAL = 24_000_000
const mebibytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`

/** A download as the updater reports it, with or without knowing how much is left. */
function download(value: number, max?: number) {
  const progress: ProgressAmount = { value, max }
  const percent = progressPercent(progress)
  const progressLabel =
    percent === null || max === undefined
      ? `${mebibytes(value)} downloaded`
      : `${percent}% · ${mebibytes(value)} of ${mebibytes(max)}`
  return { message: 'Downloading the update', progress, progressLabel }
}

export const DownloadProgress = still(download(10_100_000, TOTAL))

export const DownloadProgressUnknownTotal = still(download(4_400_000))

/**
 * A download driven by buttons: progress keeps the toast open, a lost total turns the bar
 * indeterminate, and clearing progress hands the toast back to its 3 second timer.
 */
export const ProgressLifecycle: StoryObj = {
  render: stage(
    { AppButton, AppToast },
    `<div class="mt-24 flex flex-wrap items-center gap-2">
      <AppButton v-for="(run, name) in steps" :key="name" @click="run">{{ name }}</AppButton>
    </div>
    <AppToast v-bind="toast" />`,
    () => {
      const start = { value: 0, max: TOTAL as number | undefined, running: true }
      const state = ref({ ...start })
      return {
        toast: computed(() => {
          const { value, max, running } = state.value
          const report = download(value, max)
          return running ? { ...report, duration: 0 } : { message: report.message, duration: 3000 }
        }),
        steps: {
          'Advance download': () =>
            (state.value.value = Math.min(TOTAL, state.value.value + TOTAL / 8)),
          Reset: () => (state.value = { ...start }),
          'Unknown total': () => (state.value.max = undefined),
          'Clear progress': () => (state.value.running = false)
        }
      }
    }
  )
}
