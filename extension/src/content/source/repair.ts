// The copy laid out by itself beside the element it was made from. The page around the element gave
// it values the copy no longer gets: text styles from its parents, a rule that began outside it. What
// differs is written on the copy's elements, so it looks as the page did.
import { PROPERTIES, INHERITED } from '../capture'

/** Read in pixels once laid out, so what makes them differ is another property, or the layout. */
const LAID_OUT = new Set<string>([
  'width',
  'height',
  'top',
  'right',
  'bottom',
  'left',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'grid-template-columns',
  'grid-template-rows',
  'transform',
  'transform-origin'
])
const INHERITED_ONLY = PROPERTIES.filter((property) => INHERITED.has(property))
const OWN = PROPERTIES.filter((property) => !INHERITED.has(property) && !LAID_OUT.has(property))

/** How tall Kalka's window is around an artboard: what `100vh` is there. */
const WINDOW_HEIGHT = 900
/** Files of the copy still loading are waited for this long. */
const MAX_LOAD_MS = 2_000
const MAX_SIZE_PASSES = 4
/** With more of its elements out of place than this, a copy is not the page any more. */
const MAX_MISPLACED = 0.03
/** An element may be this many pixels from its place, and a little more for each pixel above it. */
const MAX_OFF = 2
const MAX_DRIFT = 0.002

/** One element on the page, in the copy, and in the copy as it is laid out by itself. */
interface Trio {
  source: Element
  copy: Element
  shown: Element
}

type Styled = HTMLElement | SVGElement

const isStyled = (element: Element): element is Styled => 'style' in element

/** Whether two computed values are the same but for what rounding does to them. */
function isSameValue(one: string, other: string): boolean {
  if (one === other) return true
  const rounded = (value: string) => value.replace(/\d+\.\d+/g, (part) => Number(part).toFixed(2))
  return rounded(one) === rounded(other)
}

async function atMost(ms: number, work: Promise<unknown>): Promise<void> {
  await Promise.race([
    work,
    new Promise<void>((resolve) => {
      setTimeout(resolve, ms)
    })
  ])
}

class Beside {
  readonly #frame = document.createElement('iframe')
  readonly #root: Element
  readonly #trios: Trio[] = []
  readonly #view: Window
  readonly #rootSays: ReadonlySet<string>
  readonly #extra: string[] = []

  constructor(
    private readonly source: Element,
    private readonly copy: Element,
    copies: ReadonlyMap<Element, Element>,
    css: string,
    width: number
  ) {
    this.#rootSays = new Set(isStyled(copy) ? copy.style : [])
    this.#frame.setAttribute('aria-hidden', 'true')
    this.#frame.style.cssText = `position:fixed;left:-99999px;top:0;width:${width}px;height:${WINDOW_HEIGHT}px;border:0;visibility:hidden;pointer-events:none`
    document.documentElement.append(this.#frame)
    const page = this.#frame.contentDocument
    const view = this.#frame.contentWindow
    if (!page || !view) throw new Error('The page allows no frame.')
    page.open()
    page.write('<!doctype html><body></body>')
    page.close()
    this.#view = view
    // Kalka draws a page with no scrollbar, which would take room from what is as wide as the window.
    // Sheets made by a script are the ones a page's own policy lets in.
    const sheet = new (view as Window & typeof globalThis).CSSStyleSheet()
    sheet.replaceSync(
      `html{overflow:hidden!important}:where(html){font-family:kalka-unsaid}:where(body){margin:0;display:flow-root}\n${css}\n*,::before,::after{animation:none!important;transition:none!important}`
    )
    page.adoptedStyleSheets = [sheet]
    this.#root = page.importNode(copy, true)
    if (this.#root.localName === 'body') page.body.replaceWith(this.#root)
    else page.body.append(this.#root)
    const shown = [this.#root, ...this.#root.querySelectorAll('*')]
    const order = new Map([copy, ...copy.querySelectorAll('*')].map((each, at) => [each, at]))
    for (const [from, to] of copies) {
      const twin = shown[order.get(to) ?? -1]
      if (twin) this.#trios.push({ source: from, copy: to, shown: twin })
    }
  }

  /** The fonts the text is drawn in; a page not on screen does not ask for them by itself. */
  private async fontsLoaded({ fonts }: Document): Promise<void> {
    const texts = new Map<string, string>()
    const add = (style: CSSStyleDeclaration, text: string) => {
      const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      texts.set(font, (texts.get(font) ?? '') + text)
    }
    for (const { shown } of this.#trios) {
      const own = [...shown.childNodes].filter(({ nodeType }) => nodeType === Node.TEXT_NODE)
      add(this.#view.getComputedStyle(shown), own.map(({ nodeValue }) => nodeValue ?? '').join(''))
      for (const which of ['::before', '::after']) {
        const style = this.#view.getComputedStyle(shown, which)
        if (style.content.startsWith('"')) add(style, style.content.slice(1, -1))
      }
    }
    const loads = [...texts].map(([font, text]) =>
      text.trim() ? fonts.load(font, text).catch(() => []) : []
    )
    await Promise.all(loads)
    await fonts.ready
  }

  private async loaded(): Promise<void> {
    const page = this.#root.ownerDocument
    const images = Array.from(page.images, (image) => image.decode().catch(() => null))
    await atMost(MAX_LOAD_MS, Promise.all([this.fontsLoaded(page), ...images]))
  }

  private write({ copy, shown }: Trio, property: string, value: string): void {
    if (!isStyled(copy) || !isStyled(shown)) return
    shown.style.setProperty(property, value)
    const wins = this.#view.getComputedStyle(shown).getPropertyValue(property) === value
    const priority = wins ? '' : 'important'
    if (!wins) shown.style.setProperty(property, value, priority)
    copy.style.setProperty(property, value, priority)
  }

  /** Writes the values that differ; an element that gets its parent's wrong value is put right by it. */
  private fixValues(properties: readonly string[], seen: ReadonlySet<Element>): void {
    for (const trio of this.#trios) {
      // What stands for a frame or a video says its own look.
      const isStandIn = trio.source.localName !== trio.copy.localName
      if (!seen.has(trio.source) || isStandIn || trio.source.matches(':focus')) continue
      const wanted = getComputedStyle(trio.source)
      const has = this.#view.getComputedStyle(trio.shown)
      const wrong = properties.flatMap((property) => {
        // The root says itself what it is without the page around it.
        if (trio.copy === this.copy && this.#rootSays.has(property)) return []
        const value = wanted.getPropertyValue(property)
        const own = has.getPropertyValue(property)
        // What an item of a flex or a grid has when nothing is said; elsewhere it reads as 0px.
        const isUnsaid = property.startsWith('min-') && value === 'auto' && own === '0px'
        return isSameValue(own, value) || isUnsaid ? [] : [[property, value] as const]
      })
      for (const [property, value] of wrong)
        if (has.getPropertyValue(property) !== value) this.write(trio, property, value)
    }
  }

  private fixPseudo(which: '::before' | '::after', seen: ReadonlySet<Element>): void {
    for (const { source, copy, shown } of this.#trios) {
      if (!seen.has(source)) continue
      const wanted = getComputedStyle(source, which)
      const has = this.#view.getComputedStyle(shown, which)
      const isDrawn = !['none', 'normal'].includes(wanted.content)
      if (!isDrawn && ['none', 'normal'].includes(has.content)) continue
      const names = isDrawn ? ['content', ...INHERITED_ONLY, ...OWN] : ['content']
      const wrong = names.flatMap((property) => {
        const value = wanted.getPropertyValue(property)
        return has.getPropertyValue(property) === value ? [] : [`${property}: ${value} !important`]
      })
      if (wrong.length === 0) continue
      const name = `kalka-${this.#extra.length + 1}`
      copy.classList.add(name)
      shown.classList.add(name)
      this.#extra.push(`.${name}${which} { ${wrong.join('; ')} }`)
    }
  }

  private box(trio: Trio) {
    const own = trio.source.getBoundingClientRect()
    const from = this.source.getBoundingClientRect()
    const copied = trio.shown.getBoundingClientRect()
    const to = this.#root.getBoundingClientRect()
    return {
      width: copied.width - own.width,
      height: copied.height - own.height,
      left: copied.left - to.left - (own.left - from.left),
      top: copied.top - to.top - (own.top - from.top)
    }
  }

  /** Sets the size of the boxes that are not as large as on the page, where that begins. */
  private fixSizes(seen: ReadonlySet<Element>): boolean {
    const wrong = new Map<Element, { width: boolean; height: boolean; trio: Trio }>()
    for (const trio of this.#trios) {
      if (!seen.has(trio.source)) continue
      const { width, height } = this.box(trio)
      if (Math.abs(width) > 1 || Math.abs(height) > 1)
        wrong.set(trio.source, { width: Math.abs(width) > 1, height: Math.abs(height) > 1, trio })
    }
    if (wrong.size > this.#trios.length / 4) return false
    const heightInside = new Set<Element>()
    for (const [element, { height }] of wrong)
      if (height && element.parentElement) heightInside.add(element.parentElement)
    let changed = false
    for (const [element, { width, height, trio }] of wrong) {
      const style = getComputedStyle(element)
      if (style.display === 'inline' || style.display === 'contents') continue
      const parent = element.parentElement
      const isWidthOwn = width && !(parent && wrong.get(parent)?.width)
      if (isWidthOwn) this.write(trio, 'width', style.width)
      else if (height && !width && !heightInside.has(element))
        this.write(trio, 'height', style.height)
      else continue
      changed = true
    }
    return changed
  }

  /** The elements the page shows and no animation moves, which can be compared. */
  private comparable(): Set<Element> {
    const left = new Set<Element>()
    const seen = new Set<Element>()
    for (const { source } of this.#trios) {
      const parent = source.parentElement
      if (source !== this.source && parent && left.has(parent)) {
        left.add(source)
        continue
      }
      const isMoving = source.getAnimations().some(({ playState }) => playState === 'running')
      if (isMoving || getComputedStyle(source).display === 'none') left.add(source)
      if (!isMoving) seen.add(source)
    }
    return seen
  }

  /** Puts right what differs, and tells whether the copy is the page's element again. */
  async run(): Promise<{ css: string[]; isSame: boolean }> {
    const seen = this.comparable()
    this.fixValues(INHERITED_ONLY, seen)
    // Only now does the text name the fonts it is drawn in.
    await this.loaded()
    this.fixValues(OWN, seen)
    this.fixPseudo('::before', seen)
    this.fixPseudo('::after', seen)
    const sheet = this.#root.ownerDocument.adoptedStyleSheets[0]
    for (const rule of this.#extra) sheet?.insertRule(rule, sheet.cssRules.length)
    for (let pass = 0; pass < MAX_SIZE_PASSES && this.fixSizes(seen); pass++);
    const shown = this.#trios.filter(
      ({ source }) => seen.has(source) && source.getClientRects().length > 0
    )
    const start = this.source.getBoundingClientRect().top
    const misplaced = shown.filter((trio) => {
      const { top, ...rest } = this.box(trio)
      const above = Math.max(0, trio.source.getBoundingClientRect().top - start)
      return (
        Math.abs(top) > MAX_OFF + above * MAX_DRIFT ||
        Object.values(rest).some((by) => Math.abs(by) > MAX_OFF)
      )
    })
    return {
      css: this.#extra,
      isSame: misplaced.length <= Math.max(1, shown.length * MAX_MISPLACED)
    }
  }

  release(): void {
    this.#frame.remove()
  }
}

/**
 * Writes on `copy` what it needs to look as `source` does once it is alone in a window `width` wide.
 * Returns the rules its pseudo-elements need besides, or null where the copy cannot be the same.
 */
export async function repaired(
  source: Element,
  copies: ReadonlyMap<Element, Element>,
  css: string,
  width: number
): Promise<string[] | null> {
  const copy = copies.get(source)
  if (!copy) return null
  const beside = new Beside(source, copy, copies, css, width)
  try {
    const { css: extra, isSame } = await beside.run()
    return isSame ? extra : null
  } finally {
    beside.release()
  }
}
