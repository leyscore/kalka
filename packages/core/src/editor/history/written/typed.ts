import { pickBy } from 'es-toolkit'

import type { HTMLRoom, HTMLSource } from '@kalka/engine'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { styleEdits } from '@kalka/scene-graph/css-model'

import { shownField, typeInField } from '#core/editor/page-elements/fields'
import { layerElement, readElement } from '#core/editor/page-elements/tree'

import { showWords } from './visibility'
import { writeWords } from './words'

/** What styles the words in an element from the element around them. */
const INHERITED = /^(?:color|font|letter-spacing|line-height|text-(?:align|decoration|transform))/

/** The element that holds the words of a text layer, which has none of its own for them. */
export interface WordsPlace {
  artboard: SceneNode
  element: number
  /** Whether they are what a form control shows, rather than text in the page. */
  isField: boolean
}

const letters = (text: string) => text.replaceAll(/\s+/g, '')

/**
 * Where the code has the words of a text layer that stands for no element that says them all: in
 * a form control, or among markup in the one element around it, as in `<td><b>Rye</b> bread</td>`.
 * Null for a layer whose own element does, or for words no code says, as a pseudo-element's are.
 */
export function wordsPlace(graph: SceneGraph, text: SceneNode): WordsPlace | null {
  if (text.type !== 'TEXT' || !text.parentId) return null
  const parent = layerElement(graph, text.parentId)
  if (!parent) return null
  const { artboard, element, source } = parent
  if (shownField(graph, text)) return { artboard, element, isField: true }
  if (graph.getNode(text.parentId)?.childIds.length !== 1) return null
  // Typing over markup can take away the piece of text a layer was named after.
  const own = text.writtenElement === null ? undefined : source.element(text.writtenElement)
  if (own && (own.text === undefined || letters(own.text) === letters(text.text))) return null
  const says = readElement(source, element)?.text ?? ''
  return letters(says) === letters(text.text) && says !== ''
    ? { artboard, element, isField: false }
    : null
}

/** Writes an edit of a text layer into the element that holds its words. */
export function writeTyped(
  source: HTMLSource,
  { element, isField }: WordsPlace,
  before: SceneNode,
  after: SceneNode,
  parent: SceneNode | undefined,
  room: HTMLRoom
): void {
  const styles = pickBy(styleEdits(before, after, parent), (_, name) => INHERITED.test(name))
  for (const [name, value] of Object.entries(styles)) {
    source.edit({ op: 'style', id: element, name, value: value ?? null })
    source.edit({ op: 'outrank', id: element, name, ...room })
  }
  if (isField) {
    typeInField(source, element, before.text, after.text)
    return
  }
  writeWords(source, element, before, after)
  if (before.visible !== after.visible) showWords(source, element, after.visible)
}

/** Takes the words of a deleted text layer out of the element that holds them. */
export function eraseTyped(
  source: HTMLSource,
  { element, isField }: WordsPlace,
  was: string
): void {
  if (isField) typeInField(source, element, was, '')
  else source.edit({ op: 'content', id: element, html: '' })
}
