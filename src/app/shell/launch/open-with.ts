import { until } from '@vueuse/core'
import { noop } from 'es-toolkit'

import { openQueuedFiles, type QueuedFile } from '@/app/document/links/queue'
import { notificationMessages } from '@/app/i18n/notifications'
import { createDeferred } from '@/app/runtime/deferred'
import { holdBootSplash } from '@/app/shell/support/splash'
import { toast } from '@/app/shell/ui'
import { activeTab, getTabsSnapshot } from '@/app/tabs'
import { isTauri } from '@/app/tauri/env'

import { showNamedLayer } from './named-layer'

/** What the desktop shell queues for the editor: files opened with Kalka and `kalka://` links. */
const QUEUED_EVENT = 'open-associated-files'
const TAKE_QUEUED = 'take_pending_open'

/**
 * Each file reports its own failure while the queue opens. This is for the queue itself: without
 * it, an app that lost a double-clicked file would look as if it had ignored the person.
 */
function reportQueueFailure(failure: unknown): void {
  console.error('[Open With]', failure)
  const error = failure instanceof Error ? failure.message : String(failure)
  toast.error(notificationMessages.get().openQueuedFilesFailed({ error }))
}

function openPaths(): string[] {
  return getTabsSnapshot().flatMap(({ store }) => store.getSourceIdentity().path ?? [])
}

/**
 * Files the desktop app was opened with. Called while the window starts, it keeps the boot splash
 * until the first screen is known: nothing was queued, or the first file has its tab. So the
 * splash gives way to that document instead of to Home for an instant. The returned function
 * opens what is queued, then what arrives later, until the function it gives back is called.
 */
export function holdForOpenedFiles(): () => Promise<() => void> {
  const firstScreen = createDeferred<undefined>()
  const showFirstScreen = () => firstScreen.resolve(undefined)
  holdBootSplash(firstScreen.promise)

  async function openQueued(): Promise<void> {
    const { invoke } = await import('@tauri-apps/api/core')
    const files = await invoke<QueuedFile[]>(TAKE_QUEUED)
    if (files.length === 0) return
    void until(activeTab)
      .toMatch((tab) => tab?.kind !== 'home')
      .then(showFirstScreen)
    await openQueuedFiles(files, {
      openPaths,
      selectByName: showNamedLayer,
      notify: (message, level) => toast[level](message)
    })
  }

  // A link can stop on a file picker, so one round waits for the last: two at once would ask
  // twice for the same file.
  let lastRound: Promise<void> = Promise.resolve()
  function nextRound(): Promise<void> {
    lastRound = lastRound.then(openQueued).catch(reportQueueFailure).finally(showFirstScreen)
    return lastRound
  }

  return async () => {
    if (!isTauri()) {
      showFirstScreen()
      return noop
    }
    try {
      const { listen } = await import('@tauri-apps/api/event')
      const stop = await listen(QUEUED_EVENT, () => void nextRound())
      await nextRound()
      return stop
    } catch (failure) {
      showFirstScreen()
      reportQueueFailure(failure)
      return noop
    }
  }
}
