import { HTMLSource } from '@kalka/engine'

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
