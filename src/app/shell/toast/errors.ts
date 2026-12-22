import { useEventListener } from '@vueuse/core'

import { recordRuntimeError } from '@/app/diagnostics'

import { notifier } from './stack'

/**
 * Browsers report a resize observer whose callback resized something it observes as an error,
 * though nothing failed: the next frame delivers the rest. It is not the person's to act on.
 */
const BENIGN = /^ResizeObserver loop/
const UNKNOWN = 'An unexpected error occurred'

const report = notifier('error')
let listening = false

/** Shows the errors nothing caught, once for the life of the page. */
export function reportUncaughtErrors() {
  if (listening) return
  listening = true

  useEventListener(window, 'error', ({ error, message }) => {
    if (BENIGN.test(message)) return
    recordRuntimeError(error ?? message, 'window')
    report(message || UNKNOWN)
  })
  useEventListener(window, 'unhandledrejection', ({ reason }) => {
    recordRuntimeError(reason, 'rejection')
    report((reason instanceof Error ? reason.message : String(reason)) || UNKNOWN)
  })
}
