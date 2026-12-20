import { useDebounceFn, useLocalStorage } from '@vueuse/core'
import { computed, watch, type Ref } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'

import { sendClientPrototype } from './send'

/**
 * A client link kept up to date: while the file is open, the page is sent again a few seconds
 * after each change, so the link, and every page that embeds it (Notion, a site, a doc), shows
 * the latest version without anyone sending a new link. Which files do this is this computer's
 * choice, remembered per server file.
 */
const liveFiles = useLocalStorage<Record<string, boolean>>('kalka:client-link:live', {})

/** A change waits this long for the next one before the page is sent. */
const SETTLE_MS = 4000
/** Changes that never pause still go out this often. */
const MAX_WAIT_MS = 30_000

export function isClientLinkLive(documentId: string | null): boolean {
  return documentId !== null && (liveFiles.value[documentId] ?? false)
}

export function setClientLinkLive(documentId: string, on: boolean): void {
  const { [documentId]: _was, ...others } = liveFiles.value
  liveFiles.value = on ? { ...others, [documentId]: true } : others
}

/** The link's page drawn to be embedded, which any site may frame. */
export function clientLinkEmbedURL(url: string): string {
  return `${url}/embed`
}

/** The code a site pastes to show the link: the page drawn to be embedded, full width. */
export function clientLinkEmbedCode(url: string): string {
  return `<iframe src="${clientLinkEmbedURL(url)}" width="100%" height="640" style="border:0;border-radius:12px" allow="fullscreen" loading="lazy"></iframe>`
}

/**
 * Sends the page of the file a tab shows each time it settles after a change, while its client
 * link is kept up to date. Lives as long as the top bar, not the Share panel.
 */
export function useLiveClientLink(
  documentId: Readonly<Ref<string | null>>,
  store: Readonly<Ref<EditorStore | undefined>>,
  viewOnly: Readonly<Ref<boolean>>
): void {
  const live = computed(() => !viewOnly.value && isClientLinkLive(documentId.value))
  let sending = false
  let again = false

  async function send(): Promise<void> {
    const id = documentId.value
    const current = store.value
    if (!id || !current || !live.value) return
    if (sending) {
      again = true
      return
    }
    sending = true
    try {
      const sent = await sendClientPrototype(id, current)
      // The link was turned off elsewhere, or the file left the server: stop following it.
      if (sent.ok && !sent.status.enabled) setClientLinkLive(id, false)
    } finally {
      sending = false
      if (again) {
        again = false
        void sendSoon()
      }
    }
  }

  const sendSoon = useDebounceFn(send, SETTLE_MS, { maxWait: MAX_WAIT_MS })

  watch(
    () => (live.value ? store.value?.state.sceneVersion : undefined),
    (version, previous) => {
      if (version !== undefined && previous !== undefined) void sendSoon()
    }
  )
}
