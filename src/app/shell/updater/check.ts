import { promiseTimeout } from '@vueuse/core'
import type { Ref } from 'vue'

import { toast } from '@/app/shell/ui'
import { isTauri } from '@/app/tauri/env'

import { updateFailureText, type UpdaterMessages } from './messages'
import { openUpdaterWindow } from './window'

/** Startup has better things to do first than ask about updates. */
const STARTUP_DELAY_MS = 2500

interface UpdateCheckOptions {
  /** Says nothing unless there is an update, as at startup. */
  silent?: boolean
  messages: Ref<UpdaterMessages>
}

let startupCheck: Promise<void> | null = null
let running: Promise<void> | null = null

async function isUpdateAvailable(): Promise<boolean> {
  const { check } = await import('@tauri-apps/plugin-updater')
  const update = await check()
  await update?.close()
  return update !== null
}

// The main window only learns whether an update exists; the Software Update window checks again
// for its own handle, then shows the notes and installs.
async function runCheck({ silent = false, messages }: UpdateCheckOptions) {
  try {
    if (await isUpdateAvailable()) await openUpdaterWindow(messages.value.windowTitle)
    else if (!silent) toast.info(messages.value.upToDate)
  } catch (error) {
    if (silent) return
    const reason = error instanceof Error ? error.message : String(error)
    toast.warning(updateFailureText(messages.value, 'check', reason))
  }
}

/** Looks for an update and offers it in its own window; a check already under way is joined. */
export async function checkForAppUpdate(options: UpdateCheckOptions): Promise<void> {
  if (!isTauri()) return
  running ??= runCheck(options).finally(() => {
    running = null
  })
  return running
}

export function scheduleStartupUpdateCheck(messages: Ref<UpdaterMessages>): void {
  if (!isTauri()) return
  startupCheck ??= promiseTimeout(STARTUP_DELAY_MS).then(() =>
    checkForAppUpdate({ silent: true, messages })
  )
}
