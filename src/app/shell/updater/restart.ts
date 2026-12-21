import * as v from 'valibot'

import { randomHex } from '@kalka/scene-graph/random'

import { createDeferred } from '@/app/runtime/deferred'
import { isEditorWindowLabel, QUIT_CANCELLED_EVENT } from '@/app/shell/editor-windows'

// The Software Update window owns no documents, so it asks each editor window
// to run the same unsaved-changes approval as Quit before the app restarts.
export const RESTART_REQUEST_EVENT = 'updater:restart-request'
export const RESTART_REPLY_EVENT = 'updater:restart-reply'

export const RestartRequest = v.object({ id: v.string() })
export const RestartReply = v.object({ id: v.string(), approved: v.boolean() })

/** Asks one editor window about its documents; resolves true once they may close. */
async function askEditor(label: string): Promise<boolean> {
  const { emitTo, listen, TauriEvent } = await import('@tauri-apps/api/event')
  const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow')
  const editor = await WebviewWindow.getByLabel(label)
  if (!editor) return true

  // No timeout: the answer waits for the person to read the unsaved-documents prompt. An editor
  // closed meanwhile ran its own prompt and holds no documents, so it agrees.
  const id = randomHex(8)
  const answer = createDeferred<boolean>()
  const listeners = [
    await listen<unknown>(RESTART_REPLY_EVENT, ({ payload }) => {
      const reply = v.safeParse(RestartReply, payload)
      if (reply.success && reply.output.id === id) answer.resolve(reply.output.approved)
    }),
    await editor.once(TauriEvent.WINDOW_DESTROYED, () => answer.resolve(true))
  ]
  // It may have closed before anything listened for that.
  if (!(await WebviewWindow.getByLabel(label))) answer.resolve(true)
  try {
    await emitTo(label, RESTART_REQUEST_EVENT, { id })
    return await answer.promise
  } finally {
    for (const stop of listeners) stop()
  }
}

/**
 * Called from the Software Update window; asks each editor window in turn, as Quit does, and
 * resolves true once all their documents may close. The first that keeps its documents stops
 * the restart, and those that agreed ask again on their next close.
 */
export async function requestRestartApproval(): Promise<boolean> {
  const { emitTo } = await import('@tauri-apps/api/event')
  const { getAllWebviewWindows } = await import('@tauri-apps/api/webviewWindow')
  const windows = await getAllWebviewWindows()
  const editors = windows.map(({ label }) => label).filter(isEditorWindowLabel)

  for (const [asked, label] of editors.entries()) {
    if (await askEditor(label)) continue
    const agreed = editors.slice(0, asked)
    await Promise.all(agreed.map((editor) => emitTo(editor, QUIT_CANCELLED_EVENT)))
    return false
  }
  return true
}
