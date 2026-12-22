import {
  EMBED_TAGS,
  embedSheet,
  heldTag,
  isLoadingAttribute,
  isSafeAttribute,
  UNSAFE_OR_HIDDEN_TAGS
} from '@kalka/dom-css/export'

/** Elements a page may keep in the canvas although an import of it makes no layer of them. */
const KEPT_TAGS = new Set(['head', 'style', 'template', 'noscript'])

/** Elements that can hold a shadow root, besides those with a name of their own. */
const SHADOW_HOSTS =
  'article,aside,blockquote,body,div,footer,h1,h2,h3,h4,h5,h6,header,main,nav,p,section,span'

/** Empties an element that shows something from elsewhere, and keeps its room. */
function hold(element: Element): void {
  const { ownerDocument: page, localName: tag } = element
  let held = element
  if (heldTag(tag) !== tag) {
    held = page.createElement(heldTag(tag))
    for (const { name, value } of element.attributes) held.setAttribute(name, value)
    element.replaceWith(held)
  }
  held.replaceChildren()
  for (const name of held.getAttributeNames())
    if (isLoadingAttribute(name)) held.removeAttribute(name)
}

/**
 * Takes out of a page, or of a part of one, what runs or loads something, which a design never
 * does. Returns the style sheet for the room of what it embeds.
 */
export function inertPage(page: ParentNode): string {
  const embeds: Array<{ tag: string; attribute: (name: string) => string | null }> = []
  for (const element of page.querySelectorAll('*')) {
    const tag = element.localName
    const isEmbed = EMBED_TAGS.has(tag)
    if (UNSAFE_OR_HIDDEN_TAGS.has(tag) && !KEPT_TAGS.has(tag) && !isEmbed) {
      element.remove()
      continue
    }
    for (const name of element.getAttributeNames())
      if (!isSafeAttribute(name, element.getAttribute(name) ?? '')) element.removeAttribute(name)
    if (!isEmbed) continue
    embeds.push({ tag, attribute: (name) => element.getAttribute(name) })
    hold(element)
  }
  return embedSheet(embeds)
}

/**
 * Has each element the page gives a shadow root in a `<template>` draw it, with the style sheet
 * `css` in it, and returns those roots: a parser leaves them as the page wrote them.
 */
export function openShadowRoots(page: ParentNode, css: string): ShadowRoot[] {
  const roots: ShadowRoot[] = []
  for (const template of page.querySelectorAll<HTMLTemplateElement>('template[shadowrootmode]')) {
    const host = template.parentElement
    if (!host || host.shadowRoot || !(host.localName.includes('-') || host.matches(SHADOW_HOSTS)))
      continue
    const embeds = inertPage(template.content)
    const root = host.attachShadow({ mode: 'open' })
    const style = host.ownerDocument.createElement('style')
    style.textContent = css + embeds
    root.append(style, template.content)
    template.remove()
    roots.push(root, ...openShadowRoots(root, css))
  }
  return roots
}
