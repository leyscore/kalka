import { prepareForClose } from '@/app/tabs'
import { isTauri } from '@/app/tauri/env'

/**
 * Whether the app may go, asked of the open documents at most once: closing the window and Quit
 * can come together, and must not ask twice. A refusal or a failure is forgotten, so the next
 * request asks again.
 */
export function createExitApproval(ask: () => Promise<boolean>) {
  let given = false
  let asking: Promise<boolean> | null = null

  return {
    isApproved: () => given,
    /** Takes the approval back, as when another window keeps its documents and the app stays. */
    reset: (): void => {
      given = false
    },
    async confirm(): Promise<boolean> {
      if (given) return true
      asking ??= ask()
      try {
        given = await asking
        return given
      } finally {
        asking = null
      }
    }
  }
}

/** The app's own approval: every open document agreed to close. */
export const exitApproval = createExitApproval(prepareForClose)

/** Quits when the open documents agree, for the menu's Quit and for one the system asks for. */
export async function requestAppExit(): Promise<void> {
  const tell = async (word: 'window.acknowledgeClose' | 'window.cancelQuit') => {
    if (!isTauri()) return
    const { call } = await import('@/app/platform/tauri/bridge')
    void call(word)
  }
  // The main process shows a question of its own unless it hears the page is asking.
  await tell('window.acknowledgeClose')
  if (!(await exitApproval.confirm())) {
    // The other windows are not asked once this one keeps its documents.
    await tell('window.cancelQuit')
    return
  }
  const { exit } = await import('@tauri-apps/plugin-process')
  await exit(0)
}
