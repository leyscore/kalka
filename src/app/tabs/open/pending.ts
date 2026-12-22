import { noop } from 'es-toolkit'

import type { DocumentSourceIdentity } from '@/app/document/io/types'
import type { EditorStore } from '@/app/editor/session'

import { fileIdentitiesMatch, hasFileIdentity } from './identity'

/** A file still being read, and the session it will show in. */
export interface PendingFile {
  identity: DocumentSourceIdentity
  store: EditorStore
  /** Settles as the opening does, for whoever asked for the same file meanwhile. */
  opened: Promise<undefined>
}

const pendingFiles = new Set<PendingFile>()
let lastDecision: Promise<unknown> = Promise.resolve()

/**
 * Runs `decide` once every earlier decision is made. Telling whether a file is already open takes
 * time, and two requests for it at once must not both find that it is not.
 */
export function decideInTurn<T>(decide: () => Promise<T>): Promise<T> {
  const decision = lastDecision.then(decide)
  // Only its end matters here: kept, the decision would hold the last document past its tab.
  lastDecision = decision.then(noop, noop)
  return decision
}

export async function findPendingFile(
  identity: DocumentSourceIdentity
): Promise<PendingFile | null> {
  if (!hasFileIdentity(identity)) return null
  for (const file of pendingFiles) {
    if (await fileIdentitiesMatch(file.identity, identity)) return file
  }
  return null
}

/** Lists the file as being opened until the returned function is called. */
export function addPendingFile(file: PendingFile): () => void {
  pendingFiles.add(file)
  return () => pendingFiles.delete(file)
}
