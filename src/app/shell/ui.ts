import { useEventListener } from '@vueuse/core'
import { ref, shallowRef } from 'vue'

import { recordRuntimeError } from '@/app/diagnostics'
import { isTauri } from '@/app/tauri/env'
import type { ProgressAmount } from '@/components/ui/feedback/progress'
import type { ToastVariant } from '@/components/ui/feedback/toast'

export type { ToastVariant } from '@/components/ui/feedback/toast'

export interface ToastAction {
  label: string
  run: () => void
  /** The action the notification is for, drawn as its main button; others are secondary. */
  primary?: boolean
}

/** A notification with a title over its text, or with more than one action. */
export interface NotifyOptions {
  /** What happened or what is offered, in a few words. */
  heading?: string
  message: string
  variant?: ToastVariant
  /** At most two: the main one first. */
  actions?: ToastAction[]
}

export interface Toast {
  id: number
  heading?: string
  message: string
  variant: ToastVariant
  /** Number of times this message has been raised since it appeared. */
  count: number
  actions: ToastAction[]
  /** Present while a long-running operation behind this toast reports progress. */
  progress?: ProgressAmount
  /** Measurement text beside the progress bar, formatted by the producing domain. */
  progressLabel?: string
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
  update(patch: ToastPatch): void
  dismiss(): void
}

const TOAST_DURATION = 3000
/** A toast offering an action, such as Undo, stays long enough to reach it. */
const ACTION_TOAST_DURATION = 8000
/** An offer, with a main action, stays long enough to read and decide; hovering pauses it. */
const OFFER_TOAST_DURATION = 15000
// Errors stay long enough to read but always self-clean, so a
// stuck/repeating error source can't pile up over the canvas.
const ERROR_TOAST_DURATION = 10000
// Hard cap on stacked toasts. Older toasts drop off when a new one would
// exceed this. Belt-and-suspenders against any error source we missed.
const TOAST_STACK_LIMIT = 5

const toasts = ref<Toast[]>([])
/**
 * Where notifications stack: the editor's canvas corner while a document is open, so they
 * gather in one column with its other notices instead of over the toolbar.
 */
const host = shallowRef<HTMLElement | null>(null)
let nextId = 0
let errorHandlersInitialized = false

/**
 * Shows a notification: a heading, or a main and a secondary action, are optional. Returns the
 * toast's ID, which `remove` takes, also when it merged into a visible one.
 */
function notify({ heading, message, variant = 'default', actions = [] }: NotifyOptions): number {
  // Dedupe: if the same message+variant is already visible, increment
  // its repeat count instead of stacking a duplicate. Prevents the
  // cascade-on-every-frame failure mode where a single unhealthy
  // event source floods the viewport. Toasts driven by a progress handle
  // are addressed by that handle and must never absorb or merge messages.
  const existing = toasts.value.find(
    (t) => t.message === message && t.heading === heading && t.variant === variant && !t.progress
  )
  if (existing) {
    existing.count += 1
    existing.actions = actions
    return existing.id
  }
  const id = ++nextId
  toasts.value.push({ id, heading, message, variant, count: 1, actions })
  trim()
  return id
}

function trim() {
  if (toasts.value.length > TOAST_STACK_LIMIT) {
    toasts.value.splice(0, toasts.value.length - TOAST_STACK_LIMIT)
  }
}

/** Toast-driven work keeps its toast open until progress clears or the work ends. */
export function toastDuration(entry: Toast): number {
  if (entry.progress) return 0
  if (entry.variant === 'error') return ERROR_TOAST_DURATION
  if (entry.actions.some((action) => action.primary)) return OFFER_TOAST_DURATION
  return entry.actions.length > 0 ? ACTION_TOAST_DURATION : TOAST_DURATION
}

function startProgress(
  message: string,
  options: { variant?: ToastVariant; progress?: ProgressAmount; progressLabel?: string } = {}
): ToastHandle {
  const id = ++nextId
  toasts.value.push({
    id,
    message,
    variant: options.variant ?? 'default',
    count: 1,
    actions: [],
    progress: options.progress ?? {},
    progressLabel: options.progressLabel
  })
  trim()
  return {
    update(patch) {
      // Resolve through the array so mutations land on the reactive proxy and
      // a toast that was trimmed or dismissed in the meantime is left alone.
      const entry = toasts.value.find((t) => t.id === id)
      if (!entry) return
      if (patch.message !== undefined) entry.message = patch.message
      if (patch.progress !== undefined) entry.progress = patch.progress ?? undefined
      if (patch.progressLabel !== undefined) entry.progressLabel = patch.progressLabel ?? undefined
    },
    dismiss() {
      remove(id)
    }
  }
}

function info(message: string, action?: ToastAction) {
  notify({ message, actions: action ? [action] : [] })
}

function warning(message: string, action?: ToastAction) {
  notify({ message, variant: 'warning', actions: action ? [action] : [] })
}

function error(message: string, action?: ToastAction): number {
  return notify({ message, variant: 'error', actions: action ? [action] : [] })
}


function remove(id: number) {
  toasts.value = toasts.value.filter((t) => t.id !== id)
}

/**
 * Browsers report a resize observer whose callback resized something it observes as an error,
 * though nothing failed: the next frame delivers the rest. It is not the person's to act on.
 */
const BENIGN_ERRORS = [/^ResizeObserver loop/]

function setupGlobalErrorHandler() {
  if (errorHandlersInitialized) return
  errorHandlersInitialized = true

  useEventListener(window, 'error', (e) => {
    if (BENIGN_ERRORS.some((pattern) => pattern.test(e.message))) return
    recordRuntimeError(e.error ?? e.message, 'window')
    error(e.message || 'An unexpected error occurred')
  })
  useEventListener(window, 'unhandledrejection', (e) => {
    recordRuntimeError(e.reason, 'rejection')
    const msg = e.reason instanceof Error ? e.reason.message : String(e.reason)
    error(msg || 'An unexpected error occurred')
  })
}

export const toast = {
  info,
  warning,
  error,
  notify,
  host,
  startProgress,
  remove,
  toasts,
  setupGlobalErrorHandler,
  TOAST_DURATION,
  ERROR_TOAST_DURATION
}

export async function openExternalLink(url: string) {
  if (isTauri()) {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(url)
  } else {
    window.open(url, '_blank')
  }
}
export function initials(name: string): string {
  return (
    name
      .split(' ')
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) || '?'
  )
}
export function decodeTauriStderr(raw: Uint8Array | number[] | string): string {
  if (typeof raw === 'string') return raw
  return new TextDecoder().decode(raw instanceof Uint8Array ? raw : new Uint8Array(raw))
}
