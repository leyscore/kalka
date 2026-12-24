/** What a page draws that no element's box or text node says: SVG drawings and field text. */
import type { DesignElement, LayoutBox } from '../types'

export const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

/** What paints an SVG shape, which a stylesheet or `currentColor` may set and a file must state. */
const SVG_PAINT_PROPERTIES = [
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stop-color',
  'stop-opacity',
  'opacity',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'letter-spacing',
  'text-anchor'
]

/** Those of them a shape does not take from the element around it. */
const OWN_PAINT_PROPERTIES = new Set(['stop-color', 'stop-opacity', 'opacity'])

/** Font family names in a `font-family` list, unquoted and lower case. */
function familyNames(list: string): string[] {
  return list.split(',').map((name) =>
    name
      .trim()
      .replace(/^["']|["']$/g, '')
      .toLowerCase()
  )
}

/** The page's `@font-face` rules, through `@media`, `@supports` and `@layer` blocks. */
function fontFaceRules(rules: CSSRuleList, view: Window & typeof globalThis): CSSFontFaceRule[] {
  return Array.from(rules).flatMap((rule) => {
    if (rule instanceof view.CSSFontFaceRule) return [rule]
    if (rule instanceof view.CSSGroupingRule) return fontFaceRules(rule.cssRules, view)
    return []
  })
}

/**
 * The page's web fonts an SVG's text is set in, as `@font-face` rules to carry inside the file:
 * drawn as an image, an SVG sees none of the page's fonts and can load none from the network,
 * so only faces the page embeds as `data:` URLs are kept.
 */
function embeddedFontFaces(svg: Element, view: Window & typeof globalThis): string | undefined {
  const texts = svg.querySelectorAll('text')
  if (texts.length === 0) return undefined
  const families = new Set(
    Array.from(texts).flatMap((text) => familyNames(view.getComputedStyle(text).fontFamily))
  )
  const faces = Array.from(svg.ownerDocument.styleSheets).flatMap((sheet) => {
    try {
      return fontFaceRules(sheet.cssRules, view)
    } catch {
      // A stylesheet from another origin keeps its rules to itself.
      return []
    }
  })
  const kept = faces.filter((face) => {
    const family = face.style.getPropertyValue('font-family')
    const src = face.style.getPropertyValue('src')
    return (
      familyNames(family).some((name) => families.has(name)) &&
      /url\(\s*["']?data:/.test(src) &&
      !/url\(\s*["']?(?!data:)[^"')\s]/.test(src)
    )
  })
  return kept.length > 0 ? kept.map((face) => face.cssText).join('\n') : undefined
}

/**
 * What the elements under one refer to by id: what a `<use>` draws, a gradient, a clip. A style
 * sheet can name the paint too.
 */
function referencesIn(root: Element, view: Window): string[] {
  const named = (value: string) =>
    Array.from(value.matchAll(/url\(\s*["']?#([^"')\s]+)/g), ([, id = '']) => id)
  return [root, ...root.querySelectorAll('*')].flatMap((element) => {
    const { fill, stroke } = view.getComputedStyle(element)
    const said = Array.from(element.attributes).flatMap(({ localName, value }) => {
      if (localName === 'href') return value.startsWith('#') ? [value.slice(1)] : []
      return named(value)
    })
    return [...said, ...named(fill), ...named(stroke)]
  })
}

/** What an SVG draws from others of the page, such as the icons of a sprite or its gradients. */
function referencedOutside(svg: Element, view: Window): Element[] {
  const found = new Set<Element>()
  const wanted = referencesIn(svg, view)
  for (let id = wanted.pop(); id !== undefined; id = wanted.pop()) {
    const target = svg.ownerDocument.getElementById(id)
    if (!target || target.namespaceURI !== SVG_NAMESPACE) continue
    // One that holds the drawing would hold a copy of itself.
    if (svg.contains(target) || target.contains(svg) || found.has(target)) continue
    found.add(target)
    wanted.push(...referencesIn(target, view))
  }
  return [...found]
}

/** The elements under one, each with the one in its place under a copy. */
function pairsInside(source: Element, copy: Element): { source: Element; copy: Element }[] {
  const copies = copy.querySelectorAll('*')
  return Array.from(source.querySelectorAll('*'), (element, index) => ({
    source: element,
    copy: copies[index]
  }))
}

/** What a style can move a shape by, and the point and the box it does so from. */
const PLACING_PROPERTIES = [
  'transform',
  'translate',
  'rotate',
  'scale',
  'transform-origin',
  'transform-box'
]

/** What the `transform` attribute of a shape does. */
function saidByAttribute(shape: SVGGraphicsElement): DOMMatrix {
  let matrix = new DOMMatrix()
  for (const { matrix: step } of Array.from(shape.transform.baseVal))
    matrix = matrix.multiply(DOMMatrix.fromMatrix(step))
  return matrix
}

/**
 * Has `copy` say in its `transform` attribute where the page's styles turn or move `source`, which
 * a file without them could not tell. One that only its attribute places keeps it as written.
 */
function keepPlace(source: Element, copy: Element, view: Window & typeof globalThis): void {
  const around = source.parentElement
  // An `<svg>` in another says with its `viewBox` where what it holds goes.
  if (!(source instanceof view.SVGGraphicsElement) || source instanceof view.SVGSVGElement) return
  if (!(around instanceof view.SVGGraphicsElement)) return
  const isPlaced = ['transform', 'translate', 'rotate', 'scale'].some((name) => {
    const value = view.getComputedStyle(source).getPropertyValue(name)
    return value !== '' && value !== 'none'
  })
  if (!isPlaced) return
  const outer = around.getScreenCTM()
  const drawn = source.getScreenCTM()
  if (!outer || !drawn) return
  const { a, b, c, d, e, f } = outer.inverse().multiply(drawn)
  const said = saidByAttribute(source)
  const numbers = [a, b, c, d, e, f]
  const isSaid = [said.a, said.b, said.c, said.d, said.e, said.f].every(
    (value, at) => Math.abs(value - numbers[at]) < 1e-6
  )
  if (isSaid || !numbers.every(Number.isFinite)) return
  const exact = numbers.map((value) => Number(value.toFixed(8)))
  copy.setAttribute('transform', `matrix(${exact.join(' ')})`)
  if (copy instanceof view.SVGElement)
    for (const name of PLACING_PROPERTIES) copy.style.removeProperty(name)
}

/**
 * An inline SVG as a standalone file that draws as the page drew it: every shape carries its
 * computed paint where it is not inherited, and the root its measured size and none of the
 * page's layout or animation.
 */
export function drawnSVG(svg: Element, box: LayoutBox): string | undefined {
  const view = svg.ownerDocument.defaultView
  if (!view) return undefined
  const clone = svg.cloneNode(true)
  if (!(clone instanceof view.Element)) return undefined
  const borrowed = referencedOutside(svg, view).map((source) => ({
    source,
    copy: source.cloneNode(true)
  }))
  const pairs = [{ source: svg, copy: clone }, ...borrowed].flatMap(({ source, copy }) =>
    copy instanceof view.Element ? [{ source, copy }, ...pairsInside(source, copy)] : []
  )
  for (const { source, copy } of pairs) {
    const computed = view.getComputedStyle(source)
    const around =
      source === svg || !source.parentElement ? null : view.getComputedStyle(source.parentElement)
    // What a shape only inherits is left to inherit: a symbol takes the paint of the `<use>` that
    // draws it, which its own computed style, read where it is defined, does not know.
    const paint = SVG_PAINT_PROPERTIES.filter(
      (property) =>
        !around ||
        OWN_PAINT_PROPERTIES.has(property) ||
        computed.getPropertyValue(property) !== around.getPropertyValue(property)
    )
      .map((property) => `${property}:${computed.getPropertyValue(property)}`)
      .join(';')
    // The root's own style places and animates it on the page; the layer does that now.
    const own = copy === clone ? '' : (copy.getAttribute('style') ?? '')
    copy.setAttribute('style', own ? `${own};${paint}` : paint)
    if (source !== svg) keepPlace(source, copy, view)
  }
  if (borrowed.length > 0) {
    const definitions = svg.ownerDocument.createElementNS(SVG_NAMESPACE, 'defs')
    definitions.append(...borrowed.map(({ copy }) => copy))
    clone.prepend(definitions)
  }
  const fonts = embeddedFontFaces(svg, view)
  if (fonts) {
    const style = svg.ownerDocument.createElementNS(SVG_NAMESPACE, 'style')
    style.textContent = fonts
    clone.prepend(style)
  }
  clone.setAttribute('xmlns', SVG_NAMESPACE)
  clone.setAttribute('width', String(box.width))
  clone.setAttribute('height', String(box.height))
  clone.removeAttribute('class')
  return new view.XMLSerializer().serializeToString(clone)
}

/** Input types that show a line of text: their value, or their placeholder while empty. */
const TEXT_FIELD_TYPES = new Set([
  '',
  'text',
  'search',
  'email',
  'url',
  'tel',
  'number',
  'password'
])

/** What a field shows, which lives in no text node, and whether that is its placeholder. */
interface FieldText {
  text: string
  placeholder: boolean
  /** A one-line field centers its text; a text area starts at the top. */
  centered: boolean
}

function fieldText(domElement: Element, view: Window & typeof globalThis): FieldText | undefined {
  if (domElement instanceof view.HTMLInputElement) {
    if (!TEXT_FIELD_TYPES.has(domElement.type) || domElement.type === 'password') return undefined
    const text = domElement.value || domElement.placeholder
    return text ? { text, placeholder: !domElement.value, centered: true } : undefined
  }
  if (domElement instanceof view.HTMLTextAreaElement) {
    const text = domElement.value || domElement.placeholder
    return text ? { text, placeholder: !domElement.value, centered: false } : undefined
  }
  // A drop-down shows its chosen option; a list box shows several and is left as it is.
  if (
    domElement instanceof view.HTMLSelectElement &&
    !domElement.multiple &&
    domElement.size <= 1
  ) {
    const text = domElement.selectedOptions[0]?.label
    return text ? { text, placeholder: false, centered: true } : undefined
  }
  return undefined
}

/**
 * The words a field shows, which live in no text node: a text field's value, or its placeholder
 * in the placeholder's color, or a drop-down's chosen option, as text in its content box,
 * centered as a one-line field draws it.
 */
export function readFieldText(designElement: DesignElement, domElement: Element) {
  const view = domElement.ownerDocument.defaultView
  if (!view) return
  const shown = fieldText(domElement, view)
  if (!shown || !designElement.layoutBox) return
  const style = view.getComputedStyle(domElement)
  const px = (value: string) => Number.parseFloat(value) || 0
  const box = designElement.layoutBox
  const left = px(style.borderLeftWidth) + px(style.paddingLeft)
  const right = px(style.borderRightWidth) + px(style.paddingRight)
  const top = px(style.borderTopWidth) + px(style.paddingTop)
  const bottom = px(style.borderBottomWidth) + px(style.paddingBottom)
  const fontSize = px(style.fontSize)
  const lineHeight = style.lineHeight === 'normal' ? fontSize * 1.2 : px(style.lineHeight)
  const inner = box.height - top - bottom
  if (shown.placeholder && designElement.computedStyle) {
    designElement.computedStyle.color = view.getComputedStyle(domElement, '::placeholder').color
  }
  designElement.children = [
    {
      type: 'text',
      text: shown.text,
      layoutBox: {
        x: box.x + left,
        y: box.y + top + (shown.centered ? Math.max(0, (inner - lineHeight) / 2) : 0),
        width: Math.max(1, box.width - left - right),
        height: shown.centered ? lineHeight : Math.max(lineHeight, inner)
      }
    }
  ]
}

/** What Chromium paints a chosen checkbox or radio button with when the page names no accent. */
const DEFAULT_ACCENT = '#0075ff'
const CONTROL_EDGE = '#767676'

/** A checkbox or radio button as the browser draws it, on the 13 px square it takes by default. */
function tickMarkup(input: HTMLInputElement, accentColor: string, box: LayoutBox): string {
  const accent = accentColor === 'auto' ? DEFAULT_ACCENT : accentColor
  const edge = input.checked ? accent : CONTROL_EDGE
  const shapes =
    input.type === 'radio'
      ? `<circle cx="6.5" cy="6.5" r="6" fill="#fff" stroke="${edge}"/>${input.checked ? `<circle cx="6.5" cy="6.5" r="3.5" fill="${accent}"/>` : ''}`
      : `<rect x=".5" y=".5" width="12" height="12" rx="2" fill="${input.checked ? accent : '#fff'}" stroke="${edge}"/>${input.checked ? '<path d="M3 6.8 5.4 9.2 10 3.8" fill="none" stroke="#fff" stroke-width="1.9"/>' : ''}`
  return `<svg xmlns="${SVG_NAMESPACE}" width="${box.width}" height="${box.height}" viewBox="0 0 13 13">${shapes}</svg>`
}

/** The box and tick of a checkbox or radio button the page leaves to the browser to draw. */
export function drawTick(designElement: DesignElement, domElement: Element) {
  const view = domElement.ownerDocument.defaultView
  const box = designElement.layoutBox
  if (!view || !box || !(domElement instanceof view.HTMLInputElement)) return
  if (domElement.type !== 'checkbox' && domElement.type !== 'radio') return
  const style = view.getComputedStyle(domElement)
  if (style.appearance === 'none' || box.width <= 0 || box.height <= 0) return
  designElement.children = [
    {
      type: 'element',
      tagName: 'svg',
      attrs: {},
      inlineStyle: {},
      computedStyle: { display: 'block' },
      layoutBox: { ...box },
      drawnSVG: tickMarkup(domElement, style.accentColor, box),
      children: []
    }
  ]
}
