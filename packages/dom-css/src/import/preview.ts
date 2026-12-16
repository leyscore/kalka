import { isSafeAttribute, UNSAFE_OR_HIDDEN_TAGS } from '../runtime/sanitize'

/** Keep the cost of parsing and painting a partial call bounded, even for very large designs. */
const MAX_PREVIEW_ELEMENTS = 2000

// The final import resolves assets. A draft must not fetch them, navigate or take focus.
const DEFERRED_ATTRIBUTES = new Set([
  'action',
  'autofocus',
  'background',
  'contenteditable',
  'formaction',
  'href',
  'name',
  'ping',
  'poster',
  'src',
  'srcset',
  'tabindex',
  'xlink:href'
])
const ACTIVE_SVG = new Set(['animate', 'animatemotion', 'animatetransform', 'set', 'use'])

/**
 * Parse a prefix in an inert template, where incomplete tags are handled by the browser and
 * no resources load. Only insert the resulting nodes into a sandboxed artboard with its CSP
 * already installed. In particular that policy also blocks URLs and imports in inline CSS.
 */
export function previewHTML(doc: Document, html: string): DocumentFragment | null {
  const template = doc.createElement('template')
  template.innerHTML = html
  const fragment = template.content
  const elements = fragment.querySelectorAll('*')
  if (elements.length > MAX_PREVIEW_ELEMENTS) return null
  for (const element of elements) {
    const tag = element.localName.toLowerCase()
    if ((tag !== 'style' && UNSAFE_OR_HIDDEN_TAGS.has(tag)) || ACTIVE_SVG.has(tag)) {
      element.remove()
      continue
    }
    for (const attr of Array.from(element.attributes)) {
      if (
        DEFERRED_ATTRIBUTES.has(attr.name.toLowerCase()) ||
        !isSafeAttribute(attr.name, attr.value)
      ) {
        element.removeAttributeNode(attr)
      }
    }
  }
  if (
    !fragment.querySelector(':not(style)') &&
    !Array.from(fragment.childNodes).some((node) => node.nodeType === 3 && node.textContent?.trim())
  )
    return null
  return fragment
}
