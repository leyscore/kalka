import { Annotation, type EditorState, type TransactionSpec } from '@codemirror/state'
import { isEqual } from 'es-toolkit/predicate'

import type { DesignJSXElement } from '@kalka/design-jsx'

import { patchAttributes, patchText } from './attributes'
import { patchChildren } from './children'
import { PatchDraft, type LayerSnippet } from './draft'
import { layerLinkConfig, linkedElements, setLayerBases } from './links'
import { elementOver, openingTagOf } from './syntax'

/** Marks changes written from the canvas, so they are not rendered back onto it. */
export const fromLayers = Annotation.define<boolean>()

/**
 * Patches the code where linked layers changed since it last matched them: attribute values,
 * text, and layers added, deleted or moved. The rest, and values the person wrote as
 * expressions, stay as written. Children that move keep their own changes for the patch after
 * this one, so patch until there is `null`: no change left.
 */
export function layerPatch(state: EditorState, snippet: LayerSnippet): TransactionSpec | null {
  const describe = state.facet(layerLinkConfig)?.describe
  if (!describe) return null
  const elements = state.field(linkedElements)
  const draft = new PatchDraft(state)
  const bases = new Map<string, DesignJSXElement>()
  // Parents come before their children, so what a parent rewrites is settled by then.
  for (const element of elements) {
    const [layerId] = element.layerIds
    const { base } = element
    const next = describe(layerId)
    if (!next || isEqual(base, next) || draft.isSettled(element)) continue
    bases.set(layerId, next)
    if (!base || base.tag !== next.tag) continue
    const node = elementOver(state, element)
    const tag = node && openingTagOf(node)
    if (!tag) continue
    patchAttributes(draft, tag, base, next)
    if (base.text !== next.text) patchText(draft, node, next.text)
    patchChildren(draft, node, element, elements, base, next, snippet)
  }
  if (bases.size === 0) return null
  const { effects, ...spec } = draft.finish()
  return { ...spec, effects: [setLayerBases.of(bases), ...effects] }
}
