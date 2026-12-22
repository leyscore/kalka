import { diffLines, type ChangeObject } from 'diff'
import { uniq } from 'es-toolkit/array'

import {
  graphFromDocumentChange,
  isEmptyDocumentChange,
  type DocumentChange
} from '@kalka/core/editor'
import { diffPageLayersJSX } from '@kalka/core/tools'

import { changePreviewSize } from '@/app/ai/chat/preferences'
import type { EditorStore } from '@/app/editor/active-store'

import { renderToolChangeImages } from './images'
import { setToolChange } from './store'
import type { ToolChange } from './types'

/** Longer sources keep only the changed region, so the history stays small. */
const MAX_JSX_LENGTH = 40_000
/** Unchanged source kept on each side of the changed region. */
const CLIP_CONTEXT = 2_000

/** How much of a source this part of the comparison leaves alone. */
function unchangedLength(part: ChangeObject<string> | undefined): number {
  return part && !part.added && !part.removed ? part.value.length : 0
}

/** Keeps the characters from `start` to `end`, from the start of a line, and marks what is cut. */
function clip(source: string, start: number, end: number): string {
  const from = start > 0 ? source.lastIndexOf('\n', start - 1) + 1 : 0
  let kept = source.slice(from, end)
  if (kept.length > MAX_JSX_LENGTH) kept = `${kept.slice(0, MAX_JSX_LENGTH)}\n…`
  if (from > 0) kept = `…\n${kept}`
  return end < source.length ? `${kept}\n…` : kept
}

/**
 * Clips both sources to the region where they differ, plus context, so a change deep in a
 * long layer stays visible. Clipping each source from the start would cut it off.
 */
export function clipChangedJSX(before: string, after: string): [string, string] {
  if (Math.max(before.length, after.length) <= MAX_JSX_LENGTH) return [before, after]
  const parts = diffLines(before, after)
  const start = unchangedLength(parts.at(0)) - CLIP_CONTEXT
  const tail = parts.length > 1 ? unchangedLength(parts.at(-1)) - CLIP_CONTEXT : 0
  const region = (source: string) => clip(source, start, source.length - Math.max(0, tail))
  return [region(before), region(after)]
}

/** Both states of the document around a call, frozen, so later edits cannot leak into them. */
function documentStates({ graph }: EditorStore, change: DocumentChange) {
  const beforeGraph = graphFromDocumentChange(graph, change, 'before')
  const afterGraph = graphFromDocumentChange(graph, change, 'after')
  return beforeGraph && afterGraph ? { beforeGraph, afterGraph } : null
}

/**
 * Records what a finished call changed, called right after it while the document is as the call
 * left it. The review shows one page: the one the call ran on when its layers changed, otherwise
 * the first other page whose layers did. The structural diff is immediate; images render
 * afterwards.
 */
export function recordToolChange(
  store: EditorStore,
  toolCallId: string,
  documentChange: DocumentChange
): ToolChange | null {
  const states = isEmptyDocumentChange(documentChange)
    ? null
    : documentStates(store, documentChange)
  if (!states) return null
  for (const pageId of uniq([documentChange.pageId, ...documentChange.pageIds])) {
    // The same JSX diff `diff_jsx` returns decides which layers changed.
    const layers = diffPageLayersJSX(
      { before: states.beforeGraph, after: states.afterGraph },
      pageId
    )
    if (layers.length === 0) continue
    const source = (state: 'before' | 'after') =>
      layers.flatMap((layer) => layer[state] || []).join('\n\n')
    const [before, after] = clipChangedJSX(source('before'), source('after'))
    const nodeIds = layers.map(({ id }) => id)
    const change: ToolChange = { toolCallId, pageId, nodeIds, jsx: { before, after } }
    setToolChange(change)
    void addImages(store, states, change)
    return change
  }
  return null
}

/** Pictures a recorded change once they are ready; without them the review still has the source. */
async function addImages(
  store: EditorStore,
  states: NonNullable<ReturnType<typeof documentStates>>,
  change: ToolChange
): Promise<void> {
  const size = changePreviewSize.value
  if (size === 'off') return
  try {
    const { pageId, nodeIds } = change
    const images = await renderToolChangeImages(store, { ...states, pageId, nodeIds, size })
    if (images) setToolChange({ ...change, images })
  } catch (error) {
    console.warn('Could not render AI change previews', error)
  }
}
