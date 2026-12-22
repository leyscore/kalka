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

/** How far the work behind a toast has come. */
interface WorkReport {
  progress: ProgressAmount
  /** The measurement beside the bar, formatted by whoever does the work. */
  progressLabel: string
}

/** A notification on screen; one with a `progress` stays until its work ends. */
export interface Toast extends Notice, Partial<WorkReport> {
  id: number
  /** How many times the same message arrived while it was showing. */
  count: number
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

/** What changed since the last report. `null` takes a part away; without a bar, the toast leaves. */
export type ToastPatch = Partial<Pick<Notice, 'message'>> & {
  [Part in keyof WorkReport]?: WorkReport[Part] | null
}

/** Handle for a toast that a long-running operation updates until it finishes. */
export interface ToastHandle {
  update: (patch: ToastPatch) => void
  dismiss: () => void
}
