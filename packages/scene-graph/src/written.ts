import { HTMLSource } from '@kalka/engine'

import type { CSSDeclarations } from './types'

/**
 * HTML and CSS an artboard was written as, kept as it was. It is the design: the artboard's
 * layers are what a browser makes of it. Replace the object whole, never change it in place.
 */
export interface WrittenHTML {
  html: string
}

/** The attribute that carries an element's id from the code to what a browser makes of it. */
export const WRITTEN_ELEMENT_ATTR = 'data-kalka-element'

/** A window no wider than this is a phone's. */
const PHONE_WIDTH = 500

/**
 * How tall the window of an artboard this wide is, for `100vh` and the like: the artboard itself
 * is as tall as its content.
 */
export function writtenWindowHeight(width: number): number {
  return width <= PHONE_WIDTH ? 844 : 900
}

const sources = new WeakMap<WrittenHTML, HTMLSource>()

/** The code read by the engine, once; undefined where the engine is off. */
export function writtenSource(written: WrittenHTML): HTMLSource | undefined {
  let source = sources.get(written)
  if (!source) {
    source = HTMLSource.create(written.html)
    if (source) sources.set(written, source)
  }
  return source
}

/**
 * The code to have a browser lay out for an artboard `width` wide, each element with its id in
 * {@link WRITTEN_ELEMENT_ATTR}; undefined where the engine is off.
 */
export function writtenMarkup(written: WrittenHTML, width: number): string | undefined {
  return writtenSource(written)?.shown(WRITTEN_ELEMENT_ATTR, writtenWindowHeight(width))
}

/**
 * The code with an element's `style` and, when given, its text changed, everything else left as
 * it was written; the same object when nothing changes or the page refuses it.
 */
export function editWritten(
  written: WrittenHTML,
  element: number,
  style: CSSDeclarations,
  text?: string
): WrittenHTML {
  const source = HTMLSource.create(written.html)
  if (!source) return written
  for (const [name, value] of Object.entries(style))
    source.edit({ op: 'style', id: element, name, value })
  // An element that holds nothing but text is followed by that text.
  if (text !== undefined) source.edit({ op: 'text', id: element + 1, value: text })
  const html = source.text
  if (html === written.html) {
    source.dispose()
    return written
  }
  const edited = { html }
  sources.set(edited, source)
  return edited
}

let keeps = false

/**
 * Turns on keeping the code of the pages written into a design, which then draws them. Off until
 * every edit of a layer is written into that code.
 */
export function setKeepsWrittenHTML(value: boolean): void {
  keeps = value
}

export function keepsWrittenHTML(): boolean {
  return keeps
}
