import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { measureLayerBoxes, MeasuredGeometry } from './measure'

/**
 * Laying a page out from the code it was written as. The canvas and the CLI's render host show
 * such a page with the same style sheets and read it the same way.
 *
 * The functions here are self-contained: the CLI runs their source in the render host's page.
 */

/** What another site shows is not in the design; a tint says that something goes there. */
const EMPTY_EMBED_CSS = ':where(iframe,object){background:rgb(128 128 128/.16)}'

/** The canvas's frame around a page is as tall as the page, so nothing in it scrolls. */
export const FRAME_CSS = `html{overflow:hidden!important;color-scheme:light}${EMPTY_EMBED_CSS}`

/** What moves is shown where it comes to rest. */
export const STILL_CSS =
  '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition:none!important}'

/** An artboard that is one element of its page leaves out the box of the `body` around it. */
export const BARE_BODY_CSS =
  'html,body{display:block!important;width:auto!important;max-width:none!important;height:auto!important;min-height:0!important;margin:0!important;border:0!important}body{padding:0!important}'

/** A page without scripts shows the controls of any clip, asked for or not. */
export const CLIP_CSS = 'video:not([controls])::-webkit-media-controls{display:none!important}'

/** Turns and scales move the boxes layout gave, which are what a layer's place and size are. */
export const UNTRANSFORMED_CSS =
  ':not(svg *){transform:none!important;rotate:none!important;scale:none!important;translate:none!important}'

/**
 * Gives an element drawn alone the room of a window. Its frame is as wide as the element was, so
 * a button that says more would wrap in it, where on its page it grows. One that follows the
 * width of the room keeps the frame's.
 */
export function giveRoom(root: Element): void {
  /** How wide a window is for an element drawn alone, as when it was read from its page. */
  const LONE_WINDOW = 1440
  const { body, defaultView: view } = root.ownerDocument
  if (!view) return
  const { display, float, position } = view.getComputedStyle(root)
  const hugsContent =
    /^(?:inline|table)/.test(display) ||
    float !== 'none' ||
    position === 'absolute' ||
    ('computedStyleMap' in root &&
      root.computedStyleMap().get('width')?.toString() === 'fit-content')
  if (!hugsContent) return
  const at = (width: number) => {
    body.style.setProperty('width', `${width}px`, 'important')
    return root.getBoundingClientRect()
  }
  const { left } = root.getBoundingClientRect()
  const follows = at(1e5).width !== at(2e5).width
  if (follows || at(LONE_WINDOW).left !== left) body.style.removeProperty('width')
}

/** The size of an artboard that is a whole page: as tall as what is in it. */
export function writtenPageSize(body: Element, rect: DOMRect): { width: number; height: number } {
  let bottom = rect.bottom
  for (const child of body.children) bottom = Math.max(bottom, child.getBoundingClientRect().bottom)
  return { width: rect.width, height: bottom - rect.top }
}

/** Texts that may stand beside elements, by the layer that holds them. */
export interface TextsInside {
  parent: string
  texts: Array<{
    id: string
    width: number
    keepsWidth: boolean
    align: 'start' | 'center' | 'end'
  }>
}

const ALIGN = { LEFT: 'start', JUSTIFIED: 'start', CENTER: 'center', RIGHT: 'end' } as const

/** The texts of an artboard's code, as {@link measureTextsBesideElements} takes them. */
export function textsInside(graph: SceneGraph, artboardId: string): TextsInside[] {
  const inside = new Map<string, TextsInside>()
  for (const { node } of graph.flattenTree(artboardId)) {
    if (node.type !== 'TEXT' || node.writtenElement === null || !node.parentId) continue
    const around = inside.get(node.parentId) ?? { parent: node.parentId, texts: [] }
    inside.set(node.parentId, around)
    around.texts.push({
      id: node.id,
      width: node.width,
      keepsWidth: node.textAutoResize !== 'WIDTH_AND_HEIGHT',
      align: ALIGN[node.textAlignHorizontal]
    })
  }
  return [...inside.values()]
}

/**
 * Reads where a page shown from its code draws the words that stand beside elements, such as a
 * link's after its icon: they have no element of their own. They follow each other in their parent
 * as their layers do; where it holds more or fewer of them than there are layers, nothing says
 * which is which.
 */
export function measureTextsBesideElements(
  inside: readonly TextsInside[],
  elementOf: (id: string) => Element | null | undefined
): Map<string, MeasuredGeometry> {
  /** The box of a text layer whose words the browser drew at `words`, in lines of `lineHeight`. */
  const boxAround = (
    { width: kept, keepsWidth, align }: TextsInside['texts'][number],
    words: Range,
    lineHeight: number,
    parent: DOMRect
  ): MeasuredGeometry | null => {
    const drawn = words.getBoundingClientRect()
    if (drawn.width === 0 && drawn.height === 0) return null
    const lines = new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size
    const height = Number.isFinite(lineHeight) ? lines * lineHeight : drawn.height
    // A little room, as an import leaves it. A line aligned in a wider box keeps that box.
    const hugged = Math.ceil(drawn.width) + 1
    const width = lines === 1 && keepsWidth ? Math.max(kept, hugged) : hugged
    const spare = width - drawn.width
    const before = { start: 0, center: spare / 2, end: spare }[align]
    return {
      x: drawn.left - before - parent.left,
      y: drawn.top + (drawn.height - height) / 2 - parent.top,
      width,
      height
    }
  }
  const measured = new Map<string, MeasuredGeometry>()
  for (const { parent: parentId, texts: all } of inside) {
    const layers = all.filter(({ id }) => !elementOf(id))
    const parent = layers.length > 0 ? elementOf(parentId) : null
    const view = parent?.ownerDocument.defaultView
    if (!parent || !view) continue
    const texts = [...parent.childNodes].filter(
      (child) => child.nodeType === child.TEXT_NODE && child.textContent?.trim()
    )
    if (texts.length !== layers.length) continue
    const lineHeight = Number.parseFloat(view.getComputedStyle(parent).lineHeight)
    const around = parent.getBoundingClientRect()
    for (const [at, text] of texts.entries()) {
      const words = parent.ownerDocument.createRange()
      words.selectNodeContents(text)
      const box = boxAround(layers[at], words, lineHeight, around)
      if (box) measured.set(layers[at].id, box)
    }
  }
  return measured
}

/** The layer of each element a page's code numbers, the layer itself before any copy of it. */
export function layersByElement(graph: SceneGraph, artboard: SceneNode): Map<string, string> {
  const layers = new Map<string, string>()
  for (const node of [artboard, ...graph.flattenTree(artboard.id).map((entry) => entry.node)]) {
    const element = String(node.writtenElement)
    if (node.writtenElement !== null && !layers.has(element)) layers.set(element, node.id)
  }
  return layers
}

/** What a page kept as its code takes, besides its HTML, to be laid out from it. */
export interface WrittenLayout {
  /** Goes before the page's own style sheets. */
  css: string
  /** Goes after them, for an artboard that is one element of its page. */
  bareCSS: string | null
  /** Keeps turns and scales out of the boxes read, which are those layout gave. */
  readingCSS: string
  /** The attribute that numbers the page's elements. */
  elementAttr: string
  /** The layer of each numbered element. */
  layers: Array<[element: string, layer: string]>
  /** The pictures of the `<img>` layers, which load nothing themselves. */
  images: Array<[layer: string, url: string]>
  texts: TextsInside[]
}

/** How the render host's page shows a page from its code, and reads it. */
export interface WrittenPages {
  /** Puts the page in `doc`. Returns the artboard's own element. */
  open: (doc: Document, layerAttr: string, artboard: WrittenArtboard) => Element | null
  read: (
    root: Element,
    layerAttr: string,
    artboard: WrittenArtboard
  ) => Array<[string, MeasuredGeometry]>
}

interface WrittenArtboard {
  id: string
  html: string
  written: WrittenLayout
}

/** Self-contained, as what it is made of: see {@link WrittenPages}. */
export function createWrittenPages(
  measure: typeof measureLayerBoxes,
  pageSize: typeof writtenPageSize,
  measureTexts: typeof measureTextsBesideElements,
  room: typeof giveRoom
): WrittenPages {
  /** Shows what a page embeds as the room it takes, since nothing loads or runs in it. */
  const hold = (page: Document) => {
    for (const element of page.querySelectorAll('canvas,embed,iframe,object')) {
      const held = page.createElement(element.localName === 'embed' ? 'object' : element.localName)
      for (const { name, value } of element.attributes)
        if (!/^(?:src|srcdoc|data|type|classid|code)$/.test(name)) held.setAttribute(name, value)
      element.replaceWith(held)
    }
  }
  return {
    open(doc, layerAttr, { id: artboard, html, written }) {
      const page = new DOMParser().parseFromString(html, 'text/html')
      for (const element of page.querySelectorAll('script,link,meta,base')) element.remove()
      hold(page)
      const layers = new Map(written.layers)
      for (const element of page.querySelectorAll(`[${written.elementAttr}]`)) {
        const layer = layers.get(element.getAttribute(written.elementAttr) ?? '')
        element.removeAttribute(written.elementAttr)
        if (layer) element.setAttribute(layerAttr, layer)
      }
      if (written.bareCSS === null) page.body.setAttribute(layerAttr, artboard)
      const images = new Map(written.images)
      for (const image of page.querySelectorAll('img')) {
        if (image.getAttribute('src')?.startsWith('data:')) continue
        const url = images.get(image.getAttribute(layerAttr) ?? '')
        image.removeAttribute('srcset')
        if (url) image.setAttribute('src', url)
        else image.removeAttribute('src')
      }
      const sheet = (css: string) => {
        const style = doc.createElement('style')
        style.textContent = css
        return style
      }
      const own = Array.from(page.head.querySelectorAll('style'), (style) => doc.adoptNode(style))
      doc.head.replaceChildren(sheet(written.css), ...own, sheet(written.bareCSS ?? ''))
      for (const [from, to] of [
        [page.documentElement, doc.documentElement],
        [page.body, doc.body]
      ])
        for (const { name, value } of from.attributes) to.setAttribute(name, value)
      doc.body.replaceChildren(...[...page.body.childNodes].map((node) => doc.adoptNode(node)))
      if (written.bareCSS === null) return doc.body
      return doc.querySelector(`[${layerAttr}="${CSS.escape(artboard)}"]`)
    },
    read(root, layerAttr, { id, written }) {
      const doc = root.ownerDocument
      if (root !== doc.body) room(root)
      const still = doc.createElement('style')
      still.textContent = written.readingCSS
      doc.head.append(still)
      const boxes = measure(root, id, layerAttr, (_id, element, rect) =>
        element === doc.body ? pageSize(element, rect) : { width: rect.width, height: rect.height }
      )
      const elementOf = (layer: string) =>
        doc.querySelector(`[${layerAttr}="${CSS.escape(layer)}"]`)
      // What a closed dialog or answer holds is not drawn, so its box says nothing.
      const isLeftOut = (element: Element | null) =>
        element !== null &&
        !element.checkVisibility() &&
        doc.defaultView?.getComputedStyle(element).display !== 'contents'
      const drawn = [...boxes].filter(([layer]) => !isLeftOut(elementOf(layer)))
      return [...drawn, ...measureTexts(written.texts, elementOf)]
    }
  }
}
