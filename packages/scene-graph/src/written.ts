import { isEqual, pick } from 'es-toolkit'

import { HTMLSource } from '@kalka/engine'

import { DEFAULT_FONT_FAMILY } from './constants'
import type { SceneGraph } from './index'
import type { SceneNode } from './types'

/**
 * HTML and CSS an artboard was written as, kept as it was. It is the design: the artboard's
 * layers are what a browser makes of it. Replace the object whole, never change it in place.
 */
export interface WrittenHTML {
  html: string
  /**
   * The ids of its elements and texts in document order, which `writtenElement` names. Absent
   * until an edit adds or takes one away: they are then 0, 1, 2…
   */
  ids?: readonly number[]
}

/** The attribute that carries an element's id from the code to what a browser makes of it. */
export const WRITTEN_ELEMENT_ATTR = 'data-kalka-element'

/**
 * On the `html` of a page drawn from its code: the background of its `html` or `body` is part of
 * the design. Any other page has one only because browsers do, and pictures leave it out. The
 * desktop app's image export reads it too (`electron/src/handlers/raster.ts`).
 */
export const OWN_BACKGROUND_ATTR = 'data-kalka-own-background'

/** The attribute that carries a layer's id in the HTML agents read and write back. */
export const LAYER_MARK = 'data-kalka-node-id'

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
    source = HTMLSource.create(written.html, written.ids)
    if (source) sources.set(written, source)
  }
  return source
}

/**
 * The code to have a browser lay out for an artboard `width` wide, each element with its id in
 * {@link WRITTEN_ELEMENT_ATTR}; undefined where the engine is off. With `rem`, the font size of
 * its root, it is to be shown in a document and window that are not its own.
 */
export function writtenMarkup(
  written: WrittenHTML,
  width: number,
  rem?: number
): string | undefined {
  return writtenSource(written)?.shown(WRITTEN_ELEMENT_ATTR, {
    height: writtenWindowHeight(width),
    ...(rem !== undefined && { width, rem })
  })
}

/**
 * The code after `change` edited it, everything else left as it was written; the same object when
 * nothing changes or the page refuses it.
 */
export function editWritten(
  written: WrittenHTML,
  change: (source: HTMLSource) => void
): WrittenHTML {
  const source = HTMLSource.create(written.html, written.ids)
  return source ? changedBy(source, written, change) : written
}

/**
 * {@link editWritten} for code that the edited one takes the place of: it goes on with what was
 * read of it, where reading a large page again for each of a thousand edits takes a minute. The
 * code from before is read again if someone asks for it.
 */
export function continueWritten(
  written: WrittenHTML,
  change: (source: HTMLSource) => void
): WrittenHTML {
  const source = writtenSource(written)
  if (!source) return written
  sources.delete(written)
  return changedBy(source, written, change)
}

/** The code a source now holds; `written` itself when that is what it says. */
function codeOf(source: HTMLSource, written: WrittenHTML): WrittenHTML {
  const html = source.text
  if (html === written.html) return written
  const { ids } = source
  return ids ? { html, ids } : { html }
}

function changedBy(
  source: HTMLSource,
  written: WrittenHTML,
  change: (source: HTMLSource) => void
): WrittenHTML {
  const { edits } = source
  change(source)
  const edited = source.edits === edits ? written : codeOf(source, written)
  if (edited !== written || !sources.has(written)) sources.set(edited, source)
  else source.dispose()
  return edited
}

/** The artboard whose code a layer is part of; null for a layer that is in none. */
export function writtenArtboard(graph: SceneGraph, node: SceneNode): SceneNode | null {
  let layer: SceneNode | undefined = node
  while (layer && !layer.written) layer = layer.parentId ? graph.getNode(layer.parentId) : undefined
  return layer ?? null
}

/** Documents whose layers are being read from their code. */
const reading = new WeakSet<SceneGraph>()

/** Changes layers to what their code says, which is then not to be written into it again. */
export function readingWritten(graph: SceneGraph, change: () => void): void {
  reading.add(graph)
  try {
    change()
  } finally {
    reading.delete(graph)
  }
}

export function isReadingWritten(graph: SceneGraph): boolean {
  return reading.has(graph)
}

/**
 * What the layers a gesture is changing were like before it: their code is written only once the
 * gesture ends, so until then it still says that.
 */
export class PreviewedLayers {
  private readonly fields = new Map<string, Partial<SceneNode>>()

  /** Notes what a preview of `node` changed, `previous` holding those fields as they were. */
  changed(node: SceneNode, previous: Partial<SceneNode>): void {
    const before = { ...previous, ...this.fields.get(node.id) }
    // A gesture that is given up puts every field back.
    if (isEqual(pick(node, Object.keys(before) as (keyof SceneNode)[]), before))
      this.fields.delete(node.id)
    else this.fields.set(node.id, before)
  }

  /** The changed fields as the layer's code still has them. */
  before(id: string): Partial<SceneNode> | undefined {
    return this.fields.get(id)
  }

  forget(id: string): void {
    this.fields.delete(id)
  }

  clear(): void {
    this.fields.clear()
  }
}

/**
 * What Kalka says for a page goes in a cascade layer that comes before the page's own: a rule
 * outside any layer would win over all those a page puts in layers, as Tailwind's are.
 */
const beforePage = (css: string) => `@layer kalka-page{${css}}`

/**
 * What a page kept as it was written starts from besides the browser's own styles, wherever it is
 * drawn: text that names no font is in the canvas's, and no margin goes around the page. Any rule
 * of the page wins over these.
 */
export const WRITTEN_PAGE_CSS = beforePage(
  `:where(html){font-family:${DEFAULT_FONT_FAMILY},system-ui,sans-serif}:where(body){margin:0;display:flow-root}`
)

/**
 * Has one element drawn alone, a child of `parent`, keep in its box the margin of what comes first
 * in it, as the page around it did. A `display` of its own wins over this, {@link WRITTEN_PAGE_CSS}
 * having come first.
 */
export const writtenRootCSS = (parent: string): string =>
  beforePage(
    `:where(${parent})>:where(main,div,section,article,aside,header,footer,nav,form,figure,blockquote,ul,ol){display:flow-root}`
  )

/**
 * An artboard that is one element of its page leaves out the box of the `body` around it, and the
 * margin between them.
 */
export const WRITTEN_BARE_BODY_CSS = `html,body{display:block!important;width:auto!important;max-width:none!important;height:auto!important;min-height:0!important;margin:0!important;border:0!important}body{padding:0!important}body>*{margin:0!important}${writtenRootCSS('body')}`

const DARK_CSS = /prefers-color-scheme\s*:\s*dark|light-dark\(/i

/** Whether a page has colors of its own for someone whose system is dark. */
export const hasDarkCSS = (html: string): boolean => DARK_CSS.test(html)

/**
 * The code of an artboard for one of another width, which a width the page says itself would hold
 * at the old one. `element` is the artboard's own; a page around several is as wide as its window
 * unless its `body` says otherwise.
 */
export function writtenAtWidth(
  written: WrittenHTML,
  element: number | null,
  width: number
): WrittenHTML {
  return editWritten(written, (source) => {
    const id = element ?? source.outline().find(({ kind }) => kind === 'body')?.id
    if (id === undefined) return
    const style = source.element(id)?.attributes?.style ?? ''
    const saysWidth =
      element !== null ||
      /(?:^|;)\s*width\s*:/i.test(style) ||
      source
        .rules()
        .some(
          ({ selector, declarations }) =>
            /(?:^|,)\s*body\s*(?:,|$)/i.test(selector) &&
            declarations.some(({ name }) => name === 'width')
        )
    if (!saysWidth) return
    // Pages count padding in or out of a width as they please; an artboard's holds it.
    source.edit({ op: 'style', id, name: 'box-sizing', value: 'border-box' })
    source.edit({ op: 'style', id, name: 'width', value: `${width}px` })
  })
}
