import { isInheritedProperty } from '@kalka/scene-graph/css-model'

import { serializeHTML } from '../export/html'
import { parseStyleDeclarations } from '../import/declarations'
import type {
  CSSComputeOptions,
  CSSRuntime,
  DesignDocument,
  DesignElement,
  DesignNode,
  LayoutBox
} from '../types'
import { drawnSVG, drawTick, readFieldText, SVG_NAMESPACE } from './drawn'
import { addListMarkers } from './markers'
import { addPseudoElements } from './pseudo'
import { activeStyleRules, AT_REST_ATTRIBUTE, ruleDeclarations } from './rules'
import { isSafeAttribute, UNSAFE_OR_HIDDEN_TAGS } from './sanitize'

export interface BrowserCSSRuntimeOptions {
  document?: Document
  sandbox?: 'shadow-root' | 'iframe'
}

const DEFAULT_COMPUTED_PROPERTIES = [
  'align-items',
  'aspect-ratio',
  'backdrop-filter',
  'background-clip',
  'background-color',
  'background-image',
  'border-bottom-color',
  'border-bottom-style',
  'border-bottom-left-radius',
  'border-bottom-right-radius',
  'border-bottom-width',
  'border-left-color',
  'border-left-style',
  'border-left-width',
  'border-radius',
  'border-right-color',
  'border-right-style',
  'border-right-width',
  'border-top-color',
  'border-top-style',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-top-width',
  'box-shadow',
  'color',
  'column-gap',
  'display',
  'filter',
  'align-self',
  'bottom',
  'flex-direction',
  'flex-wrap',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'gap',
  'height',
  'justify-content',
  'letter-spacing',
  'left',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'margin-top',
  'line-height',
  'max-height',
  'max-width',
  'min-height',
  'min-width',
  'object-fit',
  'opacity',
  'overflow',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'padding-top',
  'position',
  'right',
  'row-gap',
  'text-align',
  'text-decoration-line',
  'text-shadow',
  'text-transform',
  'top',
  'rotate',
  'transform',
  'visibility',
  'white-space',
  'width',
  'z-index'
] as const

function resolveBrowserDocument(documentOverride: Document | undefined): Document {
  if (documentOverride) return documentOverride
  if (typeof document === 'undefined') {
    throw new TypeError('Browser CSS runtime requires a DOM document')
  }
  return document
}

function attributesToRecord(element: Element): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const attr of Array.from(element.attributes)) {
    if (isSafeAttribute(attr.name, attr.value)) attrs[attr.name] = attr.value
  }
  return attrs
}

function domNodeToDesignNode(node: Node): DesignNode | null {
  if (node.nodeType === 3) {
    const text = node.textContent ?? ''
    return text.length > 0 ? { type: 'text', text } : null
  }

  if (node.nodeType !== 1) return null

  const element = node as Element
  if (UNSAFE_OR_HIDDEN_TAGS.has(element.tagName.toLowerCase())) return null
  const children = Array.from(element.childNodes)
    .map(domNodeToDesignNode)
    .filter((child): child is DesignNode => child !== null)
  // The attribute as written: a shorthand that uses a variable, such as `background:
  // var(--glass)`, reads back empty through `element.style`, and its paint would be lost.
  const declared = parseStyleDeclarations(element.getAttribute('style') ?? undefined)

  return {
    type: 'element',
    tagName: element.tagName.toLowerCase(),
    attrs: attributesToRecord(element),
    children,
    inlineStyle: Object.keys(declared).length > 0 ? declared : undefined
  }
}

function parseHTMLWithDocument(browserDocument: Document, html: string): DesignDocument {
  const Parser = browserDocument.defaultView?.DOMParser
  if (!Parser) throw new TypeError('Browser CSS runtime requires DOMParser')
  const parser = new Parser()
  const parsed = parser.parseFromString(html, 'text/html')
  return {
    type: 'document',
    children: Array.from(parsed.body.childNodes)
      .map(domNodeToDesignNode)
      .filter((node): node is DesignNode => node !== null)
  }
}

const MEASURE_ATTRIBUTE = 'data-kalka-measure'

/**
 * The design document to render, each element marked with its index: the HTML parser rewrites
 * invalid nesting (a `div` in a `p`), so rendered elements are found by mark, not by position.
 */
function markedForMeasure(designDocument: DesignDocument): {
  marked: DesignDocument
  elements: DesignElement[]
} {
  const marked = structuredClone(designDocument)
  const elements: DesignElement[] = []
  const visit = (node: DesignNode) => {
    if (node.type === 'text') return
    node.attrs[MEASURE_ATTRIBUTE] = String(elements.length)
    elements.push(node)
    node.children.forEach(visit)
  }
  marked.children.forEach(visit)
  return { marked, elements }
}

function computedStyleToRecord(
  style: CSSStyleDeclaration,
  options: CSSComputeOptions
): Record<string, string> {
  const entries: Record<string, string> = {}
  const properties = options.includeBrowserDefaults
    ? Array.from(style)
    : DEFAULT_COMPUTED_PROPERTIES

  for (const property of properties) {
    const value = style.getPropertyValue(property)
    if (value) entries[property] = value
  }

  return entries
}

/**
 * How long to wait for a frame before measuring anyway. A hidden or occluded window draws no
 * frames, so an agent working while the user looks elsewhere would otherwise wait forever; the
 * measures read below force layout themselves, so they are right without the frame.
 */
const FRAME_WAIT_MS = 100

function requestFrame(browserDocument: Document): Promise<void> {
  const view = browserDocument.defaultView
  if (!view?.requestAnimationFrame) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = view.setTimeout(resolve, FRAME_WAIT_MS)
    view.requestAnimationFrame(() => {
      view.clearTimeout(timer)
      resolve()
    })
  })
}

const DEFAULT_VIEWPORT_WIDTH = 1000

const AT_REST_CSS = '*,*::before,*::after{animation:none!important;transition:none!important}'
/** Lays a page out as if nothing were transformed, to read the boxes its layout gives. */
const UNTRANSFORMED_CSS =
  '*{transform:none!important;rotate:none!important;scale:none!important;translate:none!important}'

/** How long measuring waits for the page's web fonts before it goes ahead without them. */
const FONT_WAIT_MS = 4000

/** The editor's own document can have other fonts on the way: a write does not wait long for them. */
const EDITOR_FONT_WAIT_MS = 1000

function fontsLoaded(browserDocument: Document, wait = FONT_WAIT_MS): Promise<void> {
  const view = browserDocument.defaultView
  if (!view || !('fonts' in browserDocument)) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = view.setTimeout(resolve, wait)
    void browserDocument.fonts.ready.then(() => {
      view.clearTimeout(timer)
      resolve()
      return undefined
    })
  })
}

/**
 * Text that names no font is in Inter, as on the canvas, when HTML is written into a design. A
 * page brought in at its own width keeps the browser's font, as it has where it comes from.
 */
const FRAGMENT_CSS = 'html{font-family:Inter,system-ui,sans-serif}'

/** Gives a frame the faces the app loaded, for the text set in them. */
function shareFonts(from: Document, to: Document): void {
  if (!('fonts' in from) || !('fonts' in to)) return
  for (const face of from.fonts) {
    if (face.status !== 'loaded') continue
    try {
      to.fonts.add(face)
      // oxlint-disable-next-line kalka/no-silent-catch -- A face a stylesheet declares belongs to its own document.
    } catch {}
  }
}

/** No scrollbar takes room from the page, whatever the system's scrollbars or the page's own. */
const HIDDEN_SCROLLBAR_CSS =
  'html{scrollbar-width:none!important}::-webkit-scrollbar{display:none!important}'

function applySandboxHostStyle(element: HTMLElement, width = DEFAULT_VIEWPORT_WIDTH): void {
  element.style.cssText = [
    // The content must not inherit the editor's own color, font or visibility; text with no
    // font of its own falls back to the artboards' default.
    'all: initial',
    'font-family: Inter, system-ui, sans-serif',
    'position: fixed',
    'left: -100000px',
    'top: 0',
    `width: ${width}px`,
    'height: auto',
    // Not `visibility: hidden`: it inherits into the content, which would read as hidden layers.
    'opacity: 0',
    'pointer-events: none',
    'contain: layout style paint'
  ].join(';')
}

/**
 * What the content is appended to: itself, or a box the size of the layer it goes into, which
 * absolute roots are placed in and text styles come from.
 */
function contained(
  content: HTMLElement,
  { container, windowWidth = DEFAULT_VIEWPORT_WIDTH }: CSSComputeOptions
): HTMLElement {
  if (!container) return content
  const box = content.ownerDocument.createElement('div')
  box.style.cssText = `position:relative;width:${container.width}px;height:${container.height}px`
  content.style.width = `${windowWidth}px`
  for (const [property, value] of Object.entries(container.style))
    content.style.setProperty(property, value)
  box.append(content)
  return box
}

const PAGE_SELECTOR = /^(?::root|html|body)$/i

/**
 * The variables and text styles a stylesheet gives the page itself: a shadow root has no `:root`,
 * `html` or `body` for those rules to match, so its host holds them.
 */
function applyPageRules(host: HTMLElement, shadow: ShadowRoot): void {
  const view = host.ownerDocument.defaultView
  if (!view) return
  for (const rule of activeStyleRules(shadow, view)) {
    if (!rule.selectorText.split(',').some((selector) => PAGE_SELECTOR.test(selector.trim())))
      continue
    for (const property of Array.from(rule.style))
      if (isInheritedProperty(property))
        host.style.setProperty(property, rule.style.getPropertyValue(property))
  }
}

async function computeStylesInShadowRoot(
  browserDocument: Document,
  designDocument: DesignDocument,
  cssText: string,
  options: CSSComputeOptions
): Promise<DesignDocument> {
  const host = browserDocument.createElement('div')
  applySandboxHostStyle(host, options.viewportWidth)

  const shadow = host.attachShadow({ mode: 'open' })
  const style = browserDocument.createElement('style')
  style.textContent = cssText
  shadow.append(style)

  const content = browserDocument.createElement('div')
  const { marked, elements } = markedForMeasure(designDocument)
  content.innerHTML = serializeHTML(marked)
  shadow.append(contained(content, options))
  browserDocument.body.append(host)

  try {
    applyPageRules(host, shadow)
    // As below: laying the content out starts its fonts loading.
    void content.getBoundingClientRect()
    await fontsLoaded(browserDocument, EDITOR_FONT_WAIT_MS)
    await requestFrame(browserDocument)
    return copyComputedStyles(marked, elements, content, options)
  } finally {
    host.remove()
  }
}

async function computeStylesInIframe(
  browserDocument: Document,
  designDocument: DesignDocument,
  cssText: string,
  options: CSSComputeOptions
): Promise<DesignDocument> {
  const iframe = browserDocument.createElement('iframe')
  applySandboxHostStyle(iframe, options.viewportWidth ?? options.windowWidth)
  browserDocument.body.append(iframe)

  try {
    const iframeDocument = iframe.contentDocument
    if (!iframeDocument) throw new TypeError('Browser CSS runtime could not create iframe document')
    iframeDocument.open()
    // A browser's default 8px body margin would narrow the page the content lays out in; the
    // page's own stylesheet, added after, still sets the body's margin when it has one.
    // Animations and transitions would be measured mid-way; a design is read at rest.
    // The frame is shorter than most pages: a classic scrollbar would take its width from the
    // page, so a section sized to the viewport would come out 15px narrower than the artboard.
    iframeDocument.write(
      `<!doctype html><html><head><style>body{margin:0}${HIDDEN_SCROLLBAR_CSS}${options.viewportWidth === undefined ? FRAGMENT_CSS : ''}</style></head><body></body></html>`
    )
    iframeDocument.close()

    const style = iframeDocument.createElement('style')
    style.textContent = cssText
    const atRest = iframeDocument.createElement('style')
    atRest.setAttribute(AT_REST_ATTRIBUTE, '')
    atRest.textContent = AT_REST_CSS
    iframeDocument.head.append(style, atRest)
    shareFonts(browserDocument, iframeDocument)

    const content = iframeDocument.createElement('div')
    const { marked, elements } = markedForMeasure(designDocument)
    content.innerHTML = serializeHTML(marked)
    iframeDocument.body.append(contained(content, options))

    // Text measured in a fallback font would size boxes and wrap lines as the page never does.
    // Laying the content out first is what starts its fonts loading.
    void content.getBoundingClientRect()
    await fontsLoaded(iframeDocument)
    await requestFrame(iframeDocument)
    return copyComputedStyles(marked, elements, content, options)
  } finally {
    iframe.remove()
  }
}

function boxOf(rect: DOMRect, origin: DOMRect): LayoutBox {
  return {
    x: rect.left - origin.left,
    y: rect.top - origin.top,
    width: rect.width,
    height: rect.height
  }
}

/**
 * An element's box before its transform: the layer model draws a transformed element at its
 * own size, so a rotated or tilted element keeps its width and sits where its middle shows.
 */
function layoutBoxOf(element: Element, origin: DOMRect): LayoutBox {
  const rect = element.getBoundingClientRect()
  const view = element.ownerDocument.defaultView
  const style = view?.getComputedStyle(element)
  // `rotate`, `scale` and `translate` transform as `transform` does; Tailwind 4 writes them.
  const transformed =
    !!style &&
    [style.transform, style.rotate, style.scale, style.translate].some(
      (value) => value !== 'none' && value !== ''
    )
  const sized = element as Partial<HTMLElement>
  if (!transformed || sized.offsetWidth === undefined || sized.offsetHeight === undefined)
    return boxOf(rect, origin)
  const width = sized.offsetWidth
  const height = sized.offsetHeight
  return {
    x: rect.left + rect.width / 2 - width / 2 - origin.left,
    y: rect.top + rect.height / 2 - height / 2 - origin.top,
    width,
    height
  }
}

function keepsSpaces(node: Node): boolean {
  const parent = node.parentElement
  const whiteSpace = parent && node.ownerDocument?.defaultView?.getComputedStyle(parent).whiteSpace
  return !!whiteSpace && /^(?:pre|pre-wrap|break-spaces)\b/.test(whiteSpace)
}

/** The box a text node's lines take, from a range over it. */
function textBox(node: Node, origin: DOMRect): LayoutBox | undefined {
  const range = node.ownerDocument?.createRange()
  if (!range) return undefined
  range.selectNodeContents(node)
  // The space between it and the words before it is not part of the layer's text.
  const blank = keepsSpaces(node) ? 0 : (node.nodeValue ?? '').search(/\S/)
  if (blank > 0) range.setStart(node, blank)
  const rect = range.getBoundingClientRect()
  if (!(rect.width > 0 || rect.height > 0)) return undefined
  const box = boxOf(rect, origin)
  // A range covers each line's glyph area, which a line height tighter than the font's own
  // overflows; the text layer sets its lines that tight, so it takes the line boxes. A looser
  // line is left to the element around it, which centers the words in its own box.
  const parent = node.parentElement
  const view = node.ownerDocument?.defaultView
  const first = range.getClientRects().item(0)
  const lineHeight =
    parent && view ? Number.parseFloat(view.getComputedStyle(parent).lineHeight) : Number.NaN
  if (!first || !Number.isFinite(lineHeight) || lineHeight <= 0) return box
  const halfLeading = (lineHeight - first.height) / 2
  if (halfLeading > -0.5) return box
  return { ...box, y: box.y - halfLeading, height: box.height + 2 * halfLeading }
}

/**
 * How far into its box a text node's first line starts: text after an inline box on the same
 * line begins mid-line and wraps back to the block's edge, so its box starts left of its words.
 */
function firstLineIndent(node: Node): number | undefined {
  const range = node.ownerDocument?.createRange()
  if (!range) return undefined
  range.selectNodeContents(node)
  const box = range.getBoundingClientRect()
  // From its first word: the space before it is not part of the layer's text.
  const blank = (node.nodeValue ?? '').search(/\S/)
  if (blank > 0) range.setStart(node, blank)
  const lines = range.getClientRects()
  const first = lines.item(0)
  if (!first || lines.length < 2) return undefined
  const indent = first.left - box.left
  return indent >= 1 ? indent : undefined
}

const SIZE_PROPERTY = /^(?:(?:min|max)-)?(width|height)$/
const PIXELS = /^(?:0|([\d.]+)px)$/
const LENGTH = /^(?:calc\(.*\)|[\d.]+(?:%|[a-z]+))$/i

/** A size in a font's characters, another one while the canvas is still loading that font. */
const OF_FONT = /\d(?:ch|ex|ic|cap|rch|rex)\b/

/** Sizes that leave padding and borders out, as layers hold them: with both. */
function sizeWithBorders(element: DesignElement, computed: CSSStyleDeclaration): void {
  const around = (...sides: string[]) =>
    sides
      .flatMap((side) => [`padding-${side}`, `border-${side}-width`])
      .reduce((sum, name) => sum + (Number.parseFloat(computed.getPropertyValue(name)) || 0), 0)
  const extra = { width: around('left', 'right'), height: around('top', 'bottom') }
  for (const style of [element.computedStyle, element.inlineStyle])
    for (const [property, value] of Object.entries(style ?? {})) {
      const axis = SIZE_PROPERTY.exec(property)?.[1]
      if (!style || (axis !== 'width' && axis !== 'height') || extra[axis] === 0) continue
      // The computed size itself is the browser's word; layers take theirs from the measured box.
      if (style === element.computedStyle && property === axis) continue
      const pixels = PIXELS.exec(value.trim())
      if (pixels) style[property] = `${Number.parseFloat(pixels[1] ?? '0') + extra[axis]}px`
      else if (LENGTH.test(value.trim())) style[property] = `calc(${value} + ${extra[axis]}px)`
    }
  if (element.inlineStyle) Reflect.deleteProperty(element.inlineStyle, 'box-sizing')
}

/** A `var()` whose fallback, if any, has at most one call inside another. */
const VARIABLE = /var\(\s*(--[^\s,)]+)\s*(?:,(?:[^()]|\([^()]*\))*)?\)/g

/** Fills in the page's variables in an element's own CSS, since they stay behind with the page. */
function fillPageVariables({ inlineStyle }: DesignElement, computed: CSSStyleDeclaration): void {
  if (!inlineStyle) return
  for (const [property, value] of Object.entries(inlineStyle))
    if (value.includes('var('))
      inlineStyle[property] = value.replace(
        VARIABLE,
        (written, name: string) => computed.getPropertyValue(name).trim() || written
      )
}

/** Sizes in a font's characters, as the page's font made them. */
function resolveFontSizes({ inlineStyle }: DesignElement, computed: CSSStyleDeclaration): void {
  if (!inlineStyle) return
  for (const [property, value] of Object.entries(inlineStyle))
    if (SIZE_PROPERTY.test(property) && OF_FONT.test(value))
      inlineStyle[property] = computed.getPropertyValue(property)
}

/**
 * Removes the insets nobody set: a browser computes all four sides of a placed box in pixels,
 * and one that names both of an axis reads as stretched between them.
 */
function dropAutoInsets(style: Record<string, string>, element: Element): void {
  if (!('computedStyleMap' in element)) return
  const written = element.computedStyleMap()
  for (const side of ['top', 'right', 'bottom', 'left'])
    if (written.get(side)?.toString() === 'auto') Reflect.deleteProperty(style, side)
}

/** An element's computed style, and what the page's rules declare for it as written. */
function readElementStyle(
  designElement: DesignElement,
  domElement: Element,
  view: Window & typeof globalThis,
  rules: readonly CSSStyleRule[],
  options: CSSComputeOptions
): void {
  const computed = view.getComputedStyle(domElement)
  designElement.computedStyle = computedStyleToRecord(computed, options)
  if (computed.position === 'absolute' || computed.position === 'fixed')
    dropAutoInsets(designElement.computedStyle, domElement)
  fillPageVariables(designElement, computed)
  // Content the page does not draw, such as the answer in a closed `<details>`, keeps a
  // `display` of its own; the browser says it has no box.
  if (
    computed.display !== 'contents' &&
    'checkVisibility' in domElement &&
    !domElement.checkVisibility()
  )
    designElement.computedStyle.display = 'none'
  if (rules.length > 0) {
    const declared = ruleDeclarations(domElement, rules, computed)
    // The element's own style wins, and names what it sets by its shorthands: an inline
    // `border-radius` must not leave a rule's four corners beside it.
    if ('style' in domElement && domElement.style instanceof view.CSSStyleDeclaration)
      for (const property of Array.from(domElement.style))
        Reflect.deleteProperty(declared, property)
    if (Object.keys(declared).length > 0)
      designElement.inlineStyle = { ...declared, ...designElement.inlineStyle }
  }
  resolveFontSizes(designElement, computed)
  if (computed.boxSizing === 'content-box') sizeWithBorders(designElement, computed)
}

/** Where an element and its own text runs were laid out, and an SVG's drawing. */
function readElementBoxes(designElement: DesignElement, domElement: Element, origin: DOMRect) {
  designElement.layoutBox = layoutBoxOf(domElement, origin)
  if (domElement.namespaceURI === SVG_NAMESPACE && domElement.localName === 'svg') {
    const markup = drawnSVG(domElement, designElement.layoutBox)
    if (markup) designElement.drawnSVG = markup
  }
  readFieldText(designElement, domElement)
  drawTick(designElement, domElement)
  // Its text runs, in order, against the rendered element's own text nodes.
  const texts = Array.from(domElement.childNodes).filter((child) => child.nodeType === 3)
  let next = 0
  for (const child of designElement.children) {
    if (child.type !== 'text') continue
    const domText = texts.at(next++)
    if (!domText) continue
    child.layoutBox = textBox(domText, origin)
    const indent = firstLineIndent(domText)
    if (indent === undefined) delete child.firstLineIndent
    else child.firstLineIndent = indent
  }
}

function copyComputedStyles(
  marked: DesignDocument,
  elements: DesignElement[],
  content: Element,
  options: CSSComputeOptions
): DesignDocument {
  const view = content.ownerDocument.defaultView
  if (!view) throw new TypeError('Browser CSS runtime requires getComputedStyle')

  const rendered = new Map<string, Element>()
  for (const element of content.querySelectorAll(`[${MEASURE_ATTRIBUTE}]`))
    rendered.set(element.getAttribute(MEASURE_ATTRIBUTE) ?? '', element)

  const origin = content.getBoundingClientRect()
  const root = content.getRootNode()
  const rules =
    root instanceof view.Document || root instanceof view.ShadowRoot
      ? activeStyleRules(root, view)
      : []
  const measured: Array<[DesignElement, Element]> = []
  for (const [index, designElement] of elements.entries()) {
    Reflect.deleteProperty(designElement.attrs, MEASURE_ATTRIBUTE)
    const domElement = rendered.get(String(index))
    if (!domElement) continue
    measured.push([designElement, domElement])
  }
  if (root instanceof view.Document || root instanceof view.ShadowRoot)
    measured.push(...addPseudoElements(measured, rules, root), ...addListMarkers(measured, rules))
  for (const [designElement, domElement] of measured)
    readElementStyle(designElement, domElement, view, rules, options)

  // Boxes are read where the layout put them, before any transform: a layer keeps its transform
  // as CSS, and a scaled container's children would otherwise come scaled twice.
  const untransformed = content.ownerDocument.createElement('style')
  untransformed.textContent = UNTRANSFORMED_CSS
  ;(root instanceof view.ShadowRoot ? root : content.ownerDocument.head).append(untransformed)
  try {
    for (const [designElement, domElement] of measured)
      readElementBoxes(designElement, domElement, origin)
  } finally {
    untransformed.remove()
  }
  // Only a page laid out at a chosen width becomes an artboard of its own; HTML written into a
  // design (write_html, pasted fragments) keeps its own root.
  if (options.viewportWidth !== undefined) {
    const body = content.ownerDocument.body
    marked.viewport = {
      width: options.viewportWidth,
      height: Math.max(origin.height, content.scrollHeight),
      bodyStyle: computedStyleToRecord(view.getComputedStyle(body), options)
    }
  }
  return marked
}

export function createBrowserCSSRuntime(options: BrowserCSSRuntimeOptions = {}): CSSRuntime {
  const browserDocument = resolveBrowserDocument(options.document)
  const sandbox = options.sandbox ?? 'shadow-root'

  return {
    kind: 'browser',
    parseHTML: (html) => parseHTMLWithDocument(browserDocument, html),
    serializeHTML,
    computeStyles: (designDocument, cssText = '', computeOptions = {}) =>
      sandbox === 'iframe'
        ? computeStylesInIframe(browserDocument, designDocument, cssText, computeOptions)
        : computeStylesInShadowRoot(browserDocument, designDocument, cssText, computeOptions)
  }
}
