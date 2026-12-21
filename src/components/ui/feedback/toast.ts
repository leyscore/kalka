import type { ThemeUI } from '@/components/ui/styles'
import type toastTheme from '@/theme/feedback/toast'

import { progressPercent, type ProgressAmount } from './progress'

/** `warning` and `error` toasts stay until closed and can be copied; `default` ones fade. */
export type ToastVariant = 'default' | 'warning' | 'error'

/** What the toast's icon and bar show: nothing running, a measured bar, or a pulsing one. */
export type ToastProgressState = 'none' | 'determinate' | 'indeterminate'

export function toastProgressState(progress?: ProgressAmount | null): ToastProgressState {
  if (!progress) return 'none'
  return progressPercent(progress) === null ? 'indeterminate' : 'determinate'
}

/** A button under the message. Only the `primary` one is filled; it is also what the bell keeps. */
export interface ToastActionProps {
  label: string
  primary?: boolean
}

export interface ToastProps {
  message: string
  /** A short title over the message, used when the toast offers something. */
  heading?: string
  variant?: ToastVariant
  /** How many times the same message arrived while this toast was showing. */
  count?: number
  /** Set while a long operation reports its progress. */
  progress?: ProgressAmount | null
  /** The measurement under the bar, already formatted by the operation. */
  progressLabel?: string
  /** Pressing one emits `action` with its index in this list. */
  actions?: readonly ToastActionProps[]
  /** Milliseconds before the toast leaves by itself; 0 keeps it while work is reported. */
  duration?: number
  copyable?: boolean
  copyLabel?: string
  copiedLabel?: string
  closeLabel?: string
  ui?: ThemeUI<typeof toastTheme>
}
