import { Annotation, type EditorState, type TransactionSpec } from '@codemirror/state'
import { isEqual } from 'es-toolkit/predicate'

import type { DesignJSXElement } from '@kalka/design-jsx'

import { patchAttributes, patchText } from './attributes'
import { patchChildren } from './children'
import { PatchDraft } from './draft'
import { layerLinkConfig, linkedElements, setLayerBases } from './links'
import { elementOver, openingTagOf } from './syntax'

/** Marks changes written from the canvas, so they are not rendered back onto it. */
export const fromLayers = Annotation.define<boolean>()

/**
 * The next change to the code where linked layers differ from what it says of them: attribute
 * values, text, and layers added, deleted or moved. Everything else stays as the person wrote it,
 * their expressions too. Children that move keep changes of their own for the next patch, so there
 * may be one after this; `null` says the code is up to date.
 */
export function layerPatch(state: EditorState): TransactionSpec | null {
  const sync = state.facet(layerLinkConfig)?.sync?.()
  if (!sync) return null
  const draft = new PatchDraft(state)
  const elements = state.field(linkedElements)
  const matched = new Map<string, DesignJSXElement>()
  // Parents come before their children, so what a parent rewrites is settled by then.
  for (const element of elements) {
    const { base, layerIds } = element
    const next = sync.describe(layerIds[0])
    if (!next || isEqual(base, next) || draft.isSettled(element)) continue
    matched.set(layerIds[0], next)
    // A layer of another type is another element, which only new code can make.
    if (base?.tag !== next.tag) continue
    const node = elementOver(state, element)
    const tag = node && openingTagOf(node)
    if (!tag) continue
    const change = { element, node, tag, base, next }
    patchAttributes(draft, change)
    patchText(draft, change)
    patchChildren(draft, change, elements, sync.snippet)
  }
  if (matched.size === 0) return null
  const { effects, ...edits } = draft.finish()
  return { ...edits, effects: [setLayerBases.of(matched), ...effects] }
}
