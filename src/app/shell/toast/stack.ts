import { ref, shallowRef } from 'vue'

import type { ProgressAmount } from '@/components/ui/feedback/progress'

import { dropFromHistory, remember, settle } from './history'
import type { NotifyOptions, Toast, ToastAction, ToastHandle, ToastVariant } from './types'

/** Whatever raises them, no more toasts than this stand over the canvas. */
const CAPACITY = 5

export const toasts = ref<Toast[]>([])

/**
 * Where notifications stack: the editor's canvas corner while a document is open, so they
 * gather in one column with its other notices instead of over the toolbar.
 */
export const host = shallowRef<HTMLElement | null>(null)

let lastId = 0

/**
 * One message at a time: a new one replaces the one showing, which stays in the bell. Work that
 * reports progress keeps its toast until it ends, within the stack's capacity.
 */
function push(content: Omit<Toast, 'id' | 'count'>): Toast {
  const toast: Toast = { ...content, id: ++lastId, count: 1 }
  const all = [...toasts.value, toast]
  const message = all.findLast(({ progress }) => !progress)
  toasts.value = all.filter((entry) => entry.progress || entry === message).slice(-CAPACITY)
  return toast
}

/**
 * The toast already saying the same thing. An unhealthy source that reports on every frame then
 * counts up on one toast. A toast that reports progress belongs to its work, so it takes in none.
 */
function showing({ heading, message, variant }: Omit<Toast, 'id' | 'count'>) {
  return toasts.value.find(
    (toast) =>
      !toast.progress &&
      toast.message === message &&
      toast.heading === heading &&
      toast.variant === variant
  )
}

/** Shows a notification and returns its toast's id, also when it joined a visible one. */
export function notify({
  heading,
  message,
  variant = 'default',
  actions = []
}: NotifyOptions): number {
  const content = { heading, message, variant, actions }
  const same = showing(content)
  if (same) {
    same.count += 1
    same.actions = actions
  }
  const toast = same ?? push(content)
  remember(toast)
  return toast.id
}

/** A plain message of one kind, with at most one action. */
export function notifier(variant: ToastVariant) {
  return (message: string, action?: ToastAction) =>
    notify({ message, variant, actions: action && [action] })
}

export function remove(id: number) {
  toasts.value = toasts.value.filter((toast) => toast.id !== id)
}

/** Runs an action of a notification, from its toast or the bell: once done, it is not offered again. */
export function act(id: number, action: ToastAction) {
  remove(id)
  settle(id)
  action.run()
}

/** Takes a notification out of the bell too, such as an offer answered another way. */
export function forget(id: number) {
  remove(id)
  dropFromHistory(id)
}

export function startProgress(
  message: string,
  {
    variant = 'default',
    progress = {},
    progressLabel
  }: { variant?: ToastVariant; progress?: ProgressAmount; progressLabel?: string } = {}
): ToastHandle {
  const { id } = push({ message, variant, actions: [], progress, progressLabel })
  return {
    update(patch) {
      // Looked up each time: the toast may be gone, and only the stack's own copy is reactive.
      const toast = toasts.value.find((entry) => entry.id === id)
      if (!toast) return
      if (patch.message !== undefined) toast.message = patch.message
      if (patch.progress !== undefined) toast.progress = patch.progress ?? undefined
      if (patch.progressLabel !== undefined) toast.progressLabel = patch.progressLabel ?? undefined
    },
    dismiss: () => remove(id)
  }
}
