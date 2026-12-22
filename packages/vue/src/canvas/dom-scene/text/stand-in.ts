import { writtenArtboard, writtenSource, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

/**
 * Where the words of a text that has no element of its own are typed, in a page drawn from its
 * code: a field shows them itself, and those of a table cell stand right in it. An element takes
 * their place for as long as they are edited.
 */
export interface TextStandIn {
  element: HTMLElement
  /** What the words are in: a one-line or a larger field, or text of the page. */
  kind: 'line' | 'area' | 'text'
  /** Puts back what the page had there. */
  remove(): void
}

/** Whether a layer is words its page's code gives no element, so none will ever be drawn. */
export function hasNoElement(graph: SceneGraph, text: SceneNode): boolean {
  const written = writtenArtboard(graph, text)?.written
  if (text.type !== 'TEXT' || !written) return false
  const { writtenElement } = text
  return (
    writtenElement === null || writtenSource(written)?.element(writtenElement)?.text !== undefined
  )
}

const px = (value: string) => Number.parseFloat(value) || 0

const INTERACTION = /user-(?:modify|select|drag)$/

/** An element that looks and lies as a field does, the field hidden meanwhile. */
function overField(field: HTMLElement): TextStandIn {
  const { ownerDocument: doc } = field
  const view = doc.defaultView ?? window
  const element = doc.createElement('kalka-text')
  const isArea = field.localName === 'textarea'
  const computed = view.getComputedStyle(field)
  for (const name of computed)
    // What a field lets a person do is not what an element to type in does.
    if (!INTERACTION.test(name)) element.style.setProperty(name, computed.getPropertyValue(name))
  const isEmpty = 'value' in field && field.value === ''
  if (isEmpty) element.style.color = view.getComputedStyle(field, '::placeholder').color
  element.style.whiteSpace = isArea ? 'pre-wrap' : 'pre'
  if (!isArea) {
    // A one-line field centers its line, however tall it is.
    const edges = [computed.paddingTop, computed.paddingBottom]
    const borders = [computed.borderTopWidth, computed.borderBottomWidth]
    const around = [...edges, ...borders].reduce((sum, edge) => sum + px(edge), 0)
    element.style.lineHeight = `${field.offsetHeight - around}px`
    element.style.overflow = 'hidden'
  }
  const { display } = field.style
  field.after(element)
  field.style.setProperty('display', 'none', 'important')
  return {
    element,
    kind: isArea ? 'area' : 'line',
    remove: () => {
      field.style.display = display
      element.remove()
    }
  }
}

const letters = (text: string | null) => (text ?? '').replaceAll(/\s+/g, '')

/** An element in place of the words in one: all in it, or the run of text that says them. */
function amongWords(around: Element, text: SceneNode, isAlone: boolean): TextStandIn | null {
  const nodes = [...around.childNodes].filter(
    (node) => isAlone || (node.nodeType === 3 && letters(node.nodeValue) === letters(text.text))
  )
  const first = nodes.at(0)
  if (!first) return null
  const element = around.ownerDocument.createElement('kalka-text')
  element.style.display = isAlone ? 'block' : 'inline-block'
  const taken = isAlone ? nodes : [first]
  first.replaceWith(element)
  for (const node of taken) if (node !== first) node.remove()
  return { element, kind: 'text', remove: () => element.replaceWith(...taken) }
}

const FIELDS = new Set(['input', 'textarea', 'select'])

/** Makes the stand-in for a text from the element its parent is drawn as. */
export function standIn(graph: SceneGraph, text: SceneNode, around: Element): TextStandIn | null {
  if (FIELDS.has(around.localName) && 'style' in around) return overField(around as HTMLElement)
  const parent = text.parentId ? graph.getNode(text.parentId) : undefined
  return amongWords(around, text, parent?.childIds.length === 1)
}
