import type { ProgressAmount } from '@/components/ui/feedback/progress'
import type { ToastVariant } from '@/components/ui/feedback/toast'

export type { ToastVariant }

export interface ToastAction {
  label: string
  run: () => void
  /** The action the notification is for, drawn as its main button; others are secondary. */
  primary?: boolean
}

/** What a notification says, wherever it shows. */
interface Notice {
  /** What happened or what is offered, in a few words. */
  heading?: string
  message: string
  variant: ToastVariant
  /** At most two: the main one first. */
  actions: ToastAction[]
}

/** A notification with a title over its text, or with more than one action. */
export type NotifyOptions = Pick<Notice, 'message'> & Partial<Notice>

export interface Toast extends Notice {
  id: number
  /** Number of times this message has been raised since it appeared. */
  count: number
  /** Present while a long-running operation behind this toast reports progress. */
  progress?: ProgressAmount
  /** Measurement text beside the progress bar, formatted by the producing domain. */
  progressLabel?: string
}

/**
 * A notification kept in the bell after its toast goes. Only main actions, such as an offer
 * nobody answered yet, stay: a secondary one, such as Undo, means something only right away.
 */
export interface NotificationEntry extends Notice {
  id: number
  /** When it last appeared, in milliseconds since the epoch. */
  time: number
  read: boolean
}

export interface ToastPatch {
  message?: string
  /** `null` clears the bar, which resumes the toast's normal auto-dismissal. */
  progress?: ProgressAmount | null
  /** `null` removes the measurement line. */
  progressLabel?: string | null
}

/** Handle for a toast that a long-running operation updates until it finishes. */
export interface ToastHandle {
  update: (patch: ToastPatch) => void
  dismiss: () => void
}
