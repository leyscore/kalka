import { LAYER_MARK } from '@kalka/scene-graph'

/**
 * A copy Kalka Snapshot made, pasted in a page that has style sheets of its own. The copy says
 * only what differs from what a browser does by itself, so rules such as `p { margin: 0 }` or
 * `.card { … }` would change it. Each element they would style says those properties too.
 */

/** The copy to use in such a page, beside one with the rules of its own site. */
const IN_PAGE_COPY = /<template data-kalka-in-page>([\s\S]*?)<\/template>/

/** The copy as its site wrote it, and the one for a page with rules of its own, if it has one. */
export function splitInPageCopy(html: string): { html: string; inPage?: string } {
  const [, inPage] = IN_PAGE_COPY.exec(html) ?? []
  return inPage === undefined ? { html } : { html: html.replace(IN_PAGE_COPY, ''), inPage }
}

/** The address the copy comes from, on its root. */
const COPY = '[data-kalka-source]:not(style)'

/** Names a layer in place of the classes it is usually named after. */
const LAYER_NAME = 'data-kalka-name'

/** What a size or an offset is when nothing says it; a browser would compute it in pixels. */
const UNSAID: readonly (readonly [RegExp, string])[] = [
  [/^max-(?:width|height|inline-size|block-size)$/, 'none'],
  [/^(?:min-)?(?:width|height|inline-size|block-size)$/, 'auto'],
  [/^(?:top|right|bottom|left|inset-.*)$/, 'auto']
]

/** Properties an element takes from the one around it, which a copy says only where they change. */
const INHERITED =
  /^(?:color|cursor|direction|font-.*|hyphens|letter-spacing|line-height|list-style-.*|overflow-wrap|text-(?:align|indent|shadow|transform|wrap-.*|rendering)|visibility|white-space.*|word-.*|writing-mode|border-collapse|border-.*-spacing|-webkit-text-.*)$/

/** Every rule for elements, those of `@media`, `@supports` and `@layer` included. */
function styleRules(rules: CSSRuleList): CSSStyleRule[] {
  return [...rules].flatMap((rule) => {
    if (rule instanceof CSSStyleRule) return [rule]
    return rule instanceof CSSGroupingRule ? styleRules(rule.cssRules) : []
  })
}

function rulesOf(page: Document): CSSStyleRule[] {
  const css = [...page.querySelectorAll('style')].map((style) => style.textContent).join('\n')
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  return styleRules(sheet.cssRules)
}

/** Whether a rule styles an element as it is, not under the pointer; no selector is an error. */
function styles({ selectorText }: CSSStyleRule, element: Element): boolean {
  try {
    return element.matches(selectorText)
  } catch (error) {
    console.warn(`Not a selector this browser reads: ${selectorText}`, error)
    return false
  }
}

/** Takes from the copy the classes the page has rules for: they mean something else there. */
function dropSharedClasses(elements: readonly Element[], rules: readonly CSSStyleRule[]): void {
  const selectors = rules.map(({ selectorText }) => selectorText).join(' ')
  const known = new Set(
    [...selectors.matchAll(/\.((?:\\.|[\w-]|\P{ASCII})+)/gu)].map(([, name = '']) =>
      name.replaceAll('\\', '')
    )
  )
  for (const element of elements) {
    const shared = [...element.classList].filter((name) => known.has(name))
    if (shared.length === 0) continue
    if (!element.hasAttribute(LAYER_NAME))
      element.setAttribute(LAYER_NAME, element.classList.value.trim())
    element.classList.remove(...shared)
    if (element.classList.length === 0) element.removeAttribute('class')
  }
}

/** What a browser gives each tag by itself, read on an empty page. */
class BrowserStyles {
  readonly #frame = document.createElement('iframe')
  readonly #byTag = new Map<string, CSSStyleDeclaration>()

  constructor() {
    this.#frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden'
    document.body.append(this.#frame)
    const page = this.#frame.contentDocument
    page?.open()
    page?.write('<!doctype html><body></body>')
    page?.close()
  }

  of({ localName, namespaceURI }: Element, property: string): string {
    let style = this.#byTag.get(localName)
    const page = this.#frame.contentDocument
    const view = this.#frame.contentWindow
    if (!style && page && view) {
      const element = page.createElementNS(namespaceURI, localName)
      page.body.append(element)
      style = view.getComputedStyle(element)
      this.#byTag.set(localName, style)
    }
    return style?.getPropertyValue(property) ?? ''
  }

  release(): void {
    this.#frame.remove()
  }
}

/** An SVG says its sizes and paints in attributes, which any rule of the page would beat. */
function attributeValue(element: Element, property: string): string | null {
  if (!(element instanceof SVGElement)) return null
  const value = element.getAttribute(property)
  return value && /^(?:width|height)$/.test(property) && /\d$/.test(value) ? `${value}px` : value
}

/** What a property is for an element whose copy does not say it. */
function unsaid(element: Element, property: string, browser: BrowserStyles): string {
  const attribute = attributeValue(element, property)
  if (attribute) return attribute
  if (INHERITED.test(property)) return 'inherit'
  const known = UNSAID.find(([pattern]) => pattern.test(property))
  return known ? known[1] : browser.of(element, property)
}

function keepOwnStyle(
  element: HTMLElement | SVGElement,
  rules: readonly CSSStyleRule[],
  browser: BrowserStyles
): void {
  for (const rule of rules) {
    if (!styles(rule, element)) continue
    for (const property of rule.style) {
      if (property.startsWith('--')) continue
      const own = element.style.getPropertyValue(property)
      const priority = rule.style.getPropertyPriority(property)
      if (own && !priority) continue
      const value = own || unsaid(element, property, browser)
      if (value) element.style.setProperty(property, value, priority)
    }
  }
}

/**
 * The HTML of a copy, to go in the layer `parentId` of a page whose code is `code`, its layers
 * marked with their ids. Other HTML takes the styles of the page it goes in, and stays as it is.
 */
export function copyAsItWas(html: string, code: string, parentId: string): string {
  if (!html.includes('data-kalka-source')) return html
  const page = new DOMParser().parseFromString(code, 'text/html')
  const rules = rulesOf(page)
  const place = page.createElement('div')
  place.innerHTML = html
  const roots = [...place.children].filter((child) => child.matches(COPY))
  if (rules.length === 0 || roots.length === 0) return html
  const elements = roots.flatMap((root) => [root, ...root.querySelectorAll('*')])
  dropSharedClasses(elements, rules)
  const parent = page.querySelector(`[${LAYER_MARK}="${CSS.escape(parentId)}"]`) ?? page.body
  // The page's selectors see the copy where it will be, with nothing between it and its parent.
  const parts = [...place.childNodes]
  parent.append(...parts)
  const browser = new BrowserStyles()
  try {
    for (const element of elements)
      if (element instanceof HTMLElement || element instanceof SVGElement)
        keepOwnStyle(element, rules, browser)
  } finally {
    browser.release()
  }
  place.append(...parts)
  return place.innerHTML
}
