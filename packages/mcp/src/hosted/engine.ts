import { deflateSync, inflateSync } from 'fflate'
import * as Y from 'yjs'

import { createGraphPeer } from '@kalka/core/collab'

import { drawWithBrowser } from '#mcp/hosted/draw'
import { createHostedMCP } from '#mcp/hosted/server'
import { createDocumentSession } from '#mcp/hosted/session'

/**
 * Everything a Kalka server needs to edit documents for agents, as one object its build embeds
 * (`server/scripts/embed-hosted.mjs`), so the server keeps no dependency on these packages.
 * `snapshot` and `restore` read and write a room's stored state, a deflated Yjs V2 update.
 */
const hostedEngine = {
  createGraphPeer,
  createDocumentSession,
  createHostedMCP,
  drawWithBrowser,
  snapshot: (ydoc: Y.Doc): Uint8Array => deflateSync(Y.encodeStateAsUpdateV2(ydoc)),
  restore: (snapshot: Uint8Array): Uint8Array => inflateSync(snapshot)
}

export type HostedEngine = typeof hostedEngine

export default hostedEngine
