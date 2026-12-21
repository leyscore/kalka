import { until } from '@vueuse/core'

import { openPendingFiles, type PendingOpenFile } from '@/app/document/io/pending-open'
import { focusNodesByName } from '@/app/editor/selection/focus'
import { notificationMessages } from '@/app/i18n/notifications'
import { createDeferred } from '@/app/runtime/deferred'
import { useSubscriptions } from '@/app/runtime/listen'
import { holdBootSplash } from '@/app/shell/support/splash'
import { toast } from '@/app/shell/ui'
import { activeTab, getActiveStore, getTabsSnapshot } from '@/app/tabs'
import { isTauri } from '@/app/tauri/env'

/** Shows a layer a link names. A search the person overtook by switching pages did not fail. */
export async function selectLinkedLayer(name: string): Promise<boolean> {
  return (await focusNodesByName(getActiveStore(), name)) !== 'missing'
}

function openPaths(): string[] {
  return getTabsSnapshot().flatMap(({ store }) => store.getSourceIdentity().path ?? [])
}

/**
 * Each file that fails to open already says so. This is for the queue itself failing, which
 * would otherwise leave the person before an app that ignored their double-click or their link.
 */
function reportQueueFailure(error: unknown): void {
  console.error('[Open With]', error)
  const reason = error instanceof Error ? error.message : String(error)
  toast.error(notificationMessages.get().openQueuedFilesFailed({ error: reason }))
}

/**
 * Opens the documents the system hands to the desktop app, at launch and while it runs: a
 * double-clicked file, an Open With, or an `kalka://` link. The boot splash stays until the first
 * one's tab is there, instead of the home screen flashing before it.
 *
 * Returns what starts it, which settles once the documents of the launch are open.
 */
export function useSystemFiles(): () => Promise<void> {
  const keep = useSubscriptions()
  const firstScreen = createDeferred<undefined>()
  const showFirstScreen = () => firstScreen.resolve(undefined)
  holdBootSplash(firstScreen.promise)

  async function openQueue() {
    const { invoke } = await import('@tauri-apps/api/core')
    const files = await invoke<PendingOpenFile[]>('take_pending_open')
    if (files.length === 0) showFirstScreen()
    else
      void until(activeTab)
        .toMatch((tab) => tab?.kind !== 'home')
        .then(showFirstScreen)
    await openPendingFiles(files, {
      openPaths,
      selectByName: selectLinkedLayer,
      notify: toast.info
    })
  }

  // A link can wait on a file picker, so what arrives meanwhile queues behind it: two turns at
  // once would ask twice for the same file.
  let turn = Promise.resolve()
  function takeTurn(): Promise<void> {
    turn = turn.then(openQueue).catch(reportQueueFailure).finally(showFirstScreen)
    return turn
  }

  return async () => {
    if (!isTauri()) return showFirstScreen()
    try {
      const { listen } = await import('@tauri-apps/api/event')
      await keep(() => listen('open-associated-files', () => void takeTurn()))
      await takeTurn()
    } catch (error) {
      reportQueueFailure(error)
    }
  }
}
