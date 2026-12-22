import { notificationMessages } from '@/app/i18n/notifications'

/** What following a link does in the app that opened it. */
export interface LinkActions {
  /** Selects the layer and zooms to it. False when no layer carries that name. */
  selectByName: (name: string) => boolean | Promise<boolean>
  notify: (message: string, level: 'info' | 'error') => void
}

const LONGEST_QUOTE = 120

/** What a link says, short enough to quote: anyone writes a link, and a toast is no place for 4 KB. */
export function quoted(text: string): string {
  return text.length > LONGEST_QUOTE ? `${text.slice(0, LONGEST_QUOTE - 1)}…` : text
}

export function quotedError(error: unknown): string {
  return quoted(error instanceof Error ? error.message : String(error))
}

/** Shows the layer a link names in the file it opened, or says why it cannot. */
export async function showLinkedLayer(
  layer: string | undefined,
  file: string,
  { selectByName, notify }: LinkActions
): Promise<void> {
  if (!layer) return
  const messages = notificationMessages.get()
  try {
    if (await selectByName(layer)) return
    notify(messages.deepLinkNodeNotFound({ node: quoted(layer), file: quoted(file) }), 'info')
  } catch (error) {
    // The search can load other pages, so one that fails does not mean the layer is missing.
    notify(messages.operationFailed({ error: quotedError(error) }), 'error')
  }
}
