import { useEventListener } from '@vueuse/core'
import * as v from 'valibot'

import { nextFrame } from '@/app/document/io/viewport'
import { getActiveEditorStore } from '@/app/editor/active-store'
import { openDesignFile, openDesignFileBatch } from '@/app/shell/menu/files'
import { IS_TAURI } from '@/constants'

/** The query parameter a page sets when it opens this tab to hand it a file. */
export const HANDOFF_PARAM = 'handoff'

/**
 * Sites that may hand this tab a file: the free tools on kalka.design open the web app in a new
 * tab, and its home page embeds it to edit the page itself; either posts the file, which stays in
 * the person's browser.
 */
const HANDOFF_ORIGINS: readonly string[] = import.meta.env.DEV
  ? ['https://kalka.design', 'http://localhost:8788', 'http://localhost:4321']
  : ['https://kalka.design']

const HandoffMessage = v.object({
  type: v.literal('kalka:open-file'),
  file: v.instance(File)
})

/** The file a message hands over, when it comes from the tab that opened this one on an allowed site. */
export function handoffFile(event: MessageEvent, opener: unknown): File | null {
  if (event.source !== opener || !HANDOFF_ORIGINS.includes(event.origin)) return null
  const message = v.safeParse(HandoffMessage, event.data)
  return message.success ? message.output.file : null
}

/** The window that may hand a file over: the tab that opened this one, else the page embedding it. */
export function handoffSender(self: Pick<Window, 'opener' | 'parent'>): Window | null {
  // A tab opened by another site sees its opener as a cross-origin window, which is no
  // `instanceof Object` in this realm: check its shape instead.
  const opener: unknown = self.opener
  if (typeof opener === 'object' && opener !== null && 'postMessage' in opener)
    return opener as Window
  return self.parent !== self ? self.parent : null
}

/** What the page that handed a file over is told once it opened, or did not. */
export type HandoffOutcome = { type: 'kalka:opened'; name: string } | { type: 'kalka:open-failed' }

/**
 * Opens the file as File → Open would, and says how that went once its first view is painted. In
 * a page that embeds the app it shows the top of its first artboard, as an HTML page does: a whole
 * site fitted in view is too small to read.
 */
export async function openHandedFile(file: File, embedded: boolean): Promise<HandoffOutcome> {
  let outcome: HandoffOutcome = { type: 'kalka:open-failed' }
  await openDesignFileBatch(
    [file],
    ({ name }) => name,
    async (handed) => {
      await openDesignFile(handed)
      if (embedded) await getActiveEditorStore().fitPageTopToViewport()
      // The view changes in one frame and is on screen by the next.
      await nextFrame()
      await nextFrame()
      outcome = { type: 'kalka:opened', name: handed.name }
    }
  )
  return outcome
}

/**
 * Opens a file a kalka.design page hands over: this tab tells its opener, or the page embedding
 * it, that it is ready; that page posts the file, and learns when it is on screen.
 */
export function useDocumentHandoff() {
  if (IS_TAURI) return
  const url = new URL(window.location.href)
  const opener = handoffSender(window)
  if (!url.searchParams.has(HANDOFF_PARAM) || !opener) return
  url.searchParams.delete(HANDOFF_PARAM)
  window.history.replaceState(window.history.state, '', url)
  const openAndAnswer = async (file: File, origin: string) => {
    opener.postMessage(await openHandedFile(file, opener === window.parent), origin)
  }
  let received = false
  useEventListener(window, 'message', (event: MessageEvent) => {
    const file = received ? null : handoffFile(event, opener)
    if (!file) return
    received = true
    void openAndAnswer(file, event.origin)
  })
  for (const origin of HANDOFF_ORIGINS) opener.postMessage({ type: 'kalka:ready' }, origin)
}
