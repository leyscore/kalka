import { TreeFragment } from '@lezer/common'

import { designJSXParser } from '../source/parser'
import { readPreview, type JSXPreviewSnapshot } from './preview'

export type { JSXPreviewNode, JSXPreviewPending, JSXPreviewSnapshot } from './preview'

/** The longest source, in UTF-16 units, that is worth previewing on every chunk. */
const MAX_LENGTH = 128_000

/** Previews one design JSX string as it arrives. */
export interface StreamingJSXParser {
  /**
   * Adds source and returns what can be drawn so far. Each call reads the whole source again, so
   * pass chunks as they are painted rather than token by token.
   */
  append(chunk: string): JSXPreviewSnapshot
  /** Forgets the source, to preview another string. */
  reset(): void
}

/**
 * Starts previewing a design JSX string while it is still being written. Nothing in it runs:
 * elements whose props are plain data are shown, and the rest is listed as pending. Snapshots
 * share nothing, so one that is kept does not change.
 */
export function createStreamingJSXParser(): StreamingJSXParser {
  let source = ''
  let parsed: readonly TreeFragment[] = []
  return {
    append(chunk) {
      const from = source.length
      const longer = source + chunk
      if (longer.length > MAX_LENGTH) throw new RangeError('JSX preview source limit exceeded')
      const added = { fromA: from, toA: from, fromB: from, toB: longer.length }
      const tree = designJSXParser.parse(longer, TreeFragment.applyChanges(parsed, [added]))
      const snapshot = readPreview(tree.topNode, longer)
      // Kept last, so a source over a limit leaves the parser as it was.
      source = longer
      parsed = TreeFragment.addTree(tree)
      return snapshot
    },
    reset() {
      source = ''
      parsed = []
    }
  }
}
