import { compact } from 'es-toolkit'

import type { HTMLSource } from '@kalka/engine'

import { styleable } from './element'

/** Wins at every width and in every state; what the page says before it stays, for later. */
const HIDING = 'display: none !important'

const styleOf = (source: HTMLSource, id: number) => source.element(id)?.attributes?.style ?? ''

/** Whether an element is one {@link showElement} took out of its page. */
export const isHiddenElement = (source: HTMLSource, id: number): boolean =>
  styleOf(source, id).endsWith(HIDING)

/**
 * Takes an element out of its page or puts it back as it was. Returns the element that says so:
 * a text gets one around it.
 */
export function showElement(source: HTMLSource, id: number, shown: boolean): number {
  const element = shown ? id : styleable(source, id)
  if (isHiddenElement(source, element) !== shown) return element
  const style = styleOf(source, element)
  const said = shown
    ? style.slice(0, -HIDING.length).replace(/;\s*$/, '')
    : style.trim().replace(/;$/, '')
  const value = shown ? said : compact([said, HIDING]).join('; ')
  source.edit({ op: 'attribute', id: element, name: 'style', value: value || null })
  return element
}

/** Hides or shows the words of a text layer that shares its element with nothing else. */
export function showWords(source: HTMLSource, element: number, shown: boolean): void {
  const inside = source.outline().filter(({ parent }) => parent === element)
  if (shown) {
    for (const { id, kind } of inside) if (kind === 'element') showElement(source, id, true)
    return
  }
  const known = new Set(source.outline().map(({ id }) => id))
  source.edit({ op: 'insert', id: element, before: null, html: '<span></span>' })
  const around = source.outline().find(({ id }) => !known.has(id))
  if (!around) return
  for (const { id } of inside) source.edit({ op: 'move', id, parent: around.id, before: null })
  showElement(source, around.id, false)
}
