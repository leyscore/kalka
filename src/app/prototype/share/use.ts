import { useClipboard } from '@vueuse/core'
import { computed, ref, watch, type Ref } from 'vue'

import { presentationStart } from '@kalka/core/editor'
import { renderNodesToHTML } from '@kalka/core/io'
import type { SceneGraph } from '@kalka/scene-graph'

import { withServerSession } from '@/app/collab/server/account'
import { ServerRequestError } from '@/app/collab/server/api'
import {
  CLIENT_LINK_OFF,
  clientLinkAPI,
  MAX_CLIENT_PROTOTYPE_BYTES,
  type ClientLinkStatus
} from '@/app/collab/server/client-link'
import { rootFieldRevision } from '@/app/document/root-revision'
import type { EditorStore } from '@/app/editor/active-store'

import { buildClientPrototype } from './prototype'

const commentRevisionOf = rootFieldRevision('comments')

/** Why sending the prototype failed, for the panel to say in words. */
export type ClientLinkProblem = 'empty' | 'too-large' | 'failed' | null

/** One screen as a standalone page, its images and the fonts it uses inline, its layers marked. */
async function renderScreen(graph: SceneGraph, screenId: string): Promise<string> {
  const { html } = await renderNodesToHTML(graph, [screenId], {
    html: 'standalone',
    assets: 'inline',
    fonts: 'used',
    sourceIds: true
  })
  return html
}

/** The page shown, as the prototype a client link serves, as JSON; null for a page with no screen. */
export async function clientPrototypeJSON(store: EditorStore): Promise<string | null> {
  const pageId = store.state.currentPageId
  const prototype = await buildClientPrototype({
    graph: store.graph,
    pageId,
    name: store.state.documentName,
    start: presentationStart(store.graph, pageId, []),
    render: renderScreen
  })
  return prototype ? JSON.stringify(prototype) : null
}

/**
 * The client link of the server file a tab shows, for the Share panel: whether it is on, its
 * address, and turning it on, updating it with the page as it is now, or off.
 */
export function useClientLink(
  documentId: Ref<string | null>,
  store: Readonly<Ref<EditorStore | undefined>>,
  open: Ref<boolean>
) {
  const status = ref<ClientLinkStatus>(CLIENT_LINK_OFF)
  const busy = ref<'publish' | 'close' | null>(null)
  const problem = ref<ClientLinkProblem>(null)
  const { copy, copied } = useClipboard({ copiedDuring: 2000 })

  async function refresh(id: string): Promise<void> {
    try {
      const next = await withServerSession((url, token) => clientLinkAPI.status(url, token, id))
      if (documentId.value === id) status.value = next
    } catch (error) {
      // A server older than client links has no such route: the link simply stays off.
      if (!(error instanceof ServerRequestError && error.status === 404))
        console.warn('[Kalka server] Could not read the client link', error)
    }
  }

  watch(
    () => [open.value, documentId.value] as const,
    ([isOpen, id]) => {
      problem.value = null
      if (!id) status.value = CLIENT_LINK_OFF
      else if (isOpen) void refresh(id)
    },
    { immediate: true }
  )

  // A client's comment reaches the document while the panel is open: its count follows.
  const commentsRevision = computed(() =>
    store.value ? commentRevisionOf(store.value.graph).value : null
  )
  watch(commentsRevision, () => {
    const id = documentId.value
    if (id && open.value && status.value.enabled) void refresh(id)
  })

  /** Sends the page as it is now; turns the link on when it was off. Returns the link's address. */
  async function publish(): Promise<string | null> {
    const id = documentId.value
    const current = store.value
    if (!id || !current || busy.value) return null
    busy.value = 'publish'
    problem.value = null
    try {
      const json = await clientPrototypeJSON(current)
      if (!json) {
        problem.value = 'empty'
        return null
      }
      if (new Blob([json]).size > MAX_CLIENT_PROTOTYPE_BYTES) {
        problem.value = 'too-large'
        return null
      }
      const next = await withServerSession((url, token) =>
        clientLinkAPI.publish(url, token, id, json)
      )
      if (documentId.value === id) status.value = next
      return next.url
    } catch (error) {
      console.error('[Kalka server] Could not share the prototype', error)
      problem.value =
        error instanceof ServerRequestError && error.status === 413 ? 'too-large' : 'failed'
      return null
    } finally {
      busy.value = null
    }
  }

  async function close(): Promise<void> {
    const id = documentId.value
    if (!id || busy.value) return
    busy.value = 'close'
    problem.value = null
    try {
      const next = await withServerSession((url, token) => clientLinkAPI.close(url, token, id))
      if (documentId.value === id) status.value = next
    } catch (error) {
      console.error('[Kalka server] Could not turn the client link off', error)
      problem.value = 'failed'
    } finally {
      busy.value = null
    }
  }

  /** The switch: on sends the prototype and copies the address, off takes the link down. */
  async function setEnabled(on: boolean): Promise<void> {
    if (on === status.value.enabled) return
    if (!on) return close()
    const url = await publish()
    if (url) void copy(url)
  }

  function copyLink(): void {
    if (status.value.url) void copy(status.value.url)
  }

  return {
    status,
    enabled: computed(() => status.value.enabled),
    busy,
    problem,
    copied,
    publish,
    setEnabled,
    copyLink
  }
}
