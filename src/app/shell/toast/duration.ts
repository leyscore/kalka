import type { Toast } from './types'

/** How long each kind of toast stays, in milliseconds; hovering one pauses it. */
export const TOAST_DURATIONS = {
  plain: 4000,
  /** Long enough to reach its button, such as Undo. */
  action: 8000,
  /** Long enough to read, and never for good: a repeating error must not cover the canvas. */
  error: 10_000,
  /** An offer, with a main action, takes reading and deciding. */
  offer: 15_000
} as const

type TimedToast = Pick<Toast, 'variant' | 'actions' | 'progress'>

function toastKind({ variant, actions }: TimedToast): keyof typeof TOAST_DURATIONS {
  if (variant === 'error') return 'error'
  if (actions.some(({ primary }) => primary)) return 'offer'
  return actions.length > 0 ? 'action' : 'plain'
}

/** How long a toast stays; one that reports progress stays (0) until its work ends. */
export function toastDuration(toast: TimedToast): number {
  return toast.progress ? 0 : TOAST_DURATIONS[toastKind(toast)]
}
