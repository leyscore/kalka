import { isTauri } from '@/app/tauri/env'

import { TOAST_DURATIONS } from './toast/duration'
import { reportUncaughtErrors } from './toast/errors'
import { clearHistory, history, markAllRead, unread } from './toast/history'
import { act, forget, host, notifier, notify, remove, startProgress, toasts } from './toast/stack'

export { toastDuration } from './toast/duration'
export type {
  NotificationEntry,
  NotifyOptions,
  Toast,
  ToastAction,
  ToastHandle,
  ToastPatch,
  ToastVariant
} from './toast/types'

export const toast = {
  toasts,
  host,
  notify,
  info: notifier('default'),
  warning: notifier('warning'),
  error: notifier('error'),
  startProgress,
  remove,
  act,
  forget,
  history,
  unread,
  markAllRead,
  clearHistory,
  setupGlobalErrorHandler: reportUncaughtErrors,
  TOAST_DURATION: TOAST_DURATIONS.plain,
  ERROR_TOAST_DURATION: TOAST_DURATIONS.error
}

/** Opens a link in the person's browser: a new tab on the web, the default browser on desktop. */
export async function openExternalLink(url: string): Promise<void> {
  if (!isTauri()) {
    window.open(url, '_blank')
    return
  }
  const { openUrl } = await import('@tauri-apps/plugin-opener')
  await openUrl(url)
}

/** A process's error output as text; the desktop bridge sends it as text or as bytes. */
export function decodeTauriStderr(raw: Uint8Array | number[] | string): string {
  return typeof raw === 'string' ? raw : new TextDecoder().decode(Uint8Array.from(raw))
}
