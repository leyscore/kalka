import { useStore } from '@nanostores/vue'
import { useEventListener } from '@vueuse/core'
import { onMounted, watch } from 'vue'

import { commonMessages, filesMessages } from '@kalka/vue'

import { exitApproval } from '@/app/document/close/exit'
import { notificationMessages } from '@/app/i18n/notifications'
import { useSubscriptions } from '@/app/runtime/listen'
import { QUIT_CANCELLED_EVENT } from '@/app/shell/editor-windows'
import { toast } from '@/app/shell/ui'
import { allTabs } from '@/app/tabs'
import { isTauri } from '@/app/tauri/env'

/** The words the main process asks with, natively, when the page does not answer it. */
async function sendNativeQuestion(): Promise<void> {
  const { notRespondingTitle, notRespondingDescription, closeAnyway } = filesMessages.get()
  const { call } = await import('@/app/platform/tauri/bridge')
  try {
    await call('window.setCloseFallback', {
      title: notRespondingTitle,
      description: notRespondingDescription,
      closeAnyway,
      cancel: commonMessages.get().cancel
    })
  } catch (error) {
    console.warn('[Close] Could not set the fallback text', error)
  }
}

/** Asks the open documents, then closes this window. A request while one is asked changes nothing. */
function windowCloser(destroy: () => Promise<void>): () => Promise<void> {
  let asking = false
  return async () => {
    if (asking || exitApproval.isApproved()) return
    asking = true
    try {
      if (await exitApproval.confirm()) await destroy()
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      toast.error(notificationMessages.get().operationFailed({ error: reason }))
    } finally {
      asking = false
    }
  }
}

/** Follows the desktop window's close button. */
async function guardWindow(): Promise<() => void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const window = getCurrentWindow()
  const close = windowCloser(() => window.destroy())
  return window.onCloseRequested((event) => {
    // Always stopped here: a window whose handler returns without it is destroyed at once.
    event.preventDefault()
    void close()
  })
}

/** A quit this window agreed to stopped at another window, which kept its documents. */
async function followCancelledQuits(): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event')
  return listen(QUIT_CANCELLED_EVENT, exitApproval.reset)
}

/** Keeps the page, and on the desktop its window, from going with unsaved changes unasked. */
export function useDocumentCloseProtection(): void {
  useEventListener(window, 'beforeunload', (event) => {
    if (exitApproval.isApproved() || !allTabs.value.some(({ isDirty }) => isDirty)) return
    event.preventDefault()
    event.returnValue = ''
  })
  if (!isTauri()) return

  const keep = useSubscriptions()
  onMounted(async () => {
    await keep(guardWindow)
    await keep(followCancelledQuits)
  })
  // Follows the interface language, so the native question speaks it too.
  watch(useStore(filesMessages), sendNativeQuestion, { immediate: true })
}
