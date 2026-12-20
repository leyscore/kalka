import { presentationStart } from '@kalka/core/editor'
import { renderNodesToHTML } from '@kalka/core/io'
import type { SceneGraph } from '@kalka/scene-graph'

import { withServerSession } from '@/app/collab/server/account'
import { ServerRequestError } from '@/app/collab/server/api'
import {
  clientLinkAPI,
  MAX_CLIENT_PROTOTYPE_BYTES,
  type ClientLinkStatus
} from '@/app/collab/server/client-link'
import type { EditorStore } from '@/app/editor/active-store'

import { buildClientPrototype } from './prototype'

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

/** What sending the prototype came to: the link as the server has it now, or why it failed. */
export type ClientPrototypeSent =
  | { ok: true; status: ClientLinkStatus }
  | { ok: false; problem: Exclude<ClientLinkProblem, null> }

/** Sends the page shown as the prototype of the server file `documentId`'s client link. */
export async function sendClientPrototype(
  documentId: string,
  store: EditorStore
): Promise<ClientPrototypeSent> {
  try {
    const json = await clientPrototypeJSON(store)
    if (!json) return { ok: false, problem: 'empty' }
    if (new Blob([json]).size > MAX_CLIENT_PROTOTYPE_BYTES)
      return { ok: false, problem: 'too-large' }
    const status = await withServerSession((url, token) =>
      clientLinkAPI.publish(url, token, documentId, json)
    )
    return { ok: true, status }
  } catch (error) {
    console.error('[Kalka server] Could not share the prototype', error)
    const tooLarge = error instanceof ServerRequestError && error.status === 413
    return { ok: false, problem: tooLarge ? 'too-large' : 'failed' }
  }
}
