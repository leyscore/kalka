import type { TreeEdit } from './edits'
import { printPatch } from './patch'

/** What a tool that compares two trees answers: their patch, or that they match. */
export function patchResult(edits: readonly TreeEdit[]) {
  return edits.length > 0
    ? { diff: printPatch(edits) }
    : { diff: null, message: 'No differences found' }
}
