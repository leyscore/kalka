// Copies an element as its site wrote it: its own markup and classes, and the rules of the page's
// style sheets about them, hovers, screen sizes, variables and animations included. Kalka keeps a
// page's code as it is, so this is what it shows and edits.
import {
  absolute,
  bringReferences,
  copyReplacement,
  DROPPED_TAGS,
  fontFaces,
  type Capture
} from '../capture'
import { rootDeclarations } from '../root'
import type { Shots } from '../shots'
import { repaired } from './repair'
import { sourceRules, wholeURLs, type SourceRules } from './rules'
import { pageSheets } from './sheets'

/** An element at least this much of its window's width lays out as the window does. */
const FILLS_WINDOW = 0.9
/** What a browser makes of `1rem` by itself. */
const DEFAULT_REM = 16
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

/** Handlers, what lets a script or a file in, and what a field would do in the copy. */
const DROPPED_ATTRIBUTE = /^(?:on.*|nonce|integrity|autofocus|srcset|sizes|loading|srcdoc)$/

interface Copying {
  copies: Map<Element, Element>
  shots: Shots | undefined
  images: number
  replaced: number
}

function copyAttributes(copy: Element, source: Element): void {
  for (const name of copy.getAttributeNames())
    if (DROPPED_ATTRIBUTE.test(name)) copy.removeAttribute(name)
  const style = copy.getAttribute('style')
  if (style) copy.setAttribute('style', wholeURLs(style, document.baseURI))
  else copy.removeAttribute('style')
  if (source instanceof HTMLImageElement)
    copy.setAttribute('src', absolute(source.currentSrc || source.src))
  if (source instanceof HTMLAnchorElement && source.hasAttribute('href'))
    copy.setAttribute('href', source.href)
  if (source instanceof HTMLInputElement) {
    if (source.type === 'password') copy.removeAttribute('value')
    else if (source.value) copy.setAttribute('value', source.value)
    copy.toggleAttribute('checked', source.checked)
  }
}

/** A field the page keeps to itself, such as the token a form is sent with. */
const isHiddenField = (element: Element) =>
  element instanceof HTMLInputElement && element.type === 'hidden'

/** Whether an element, with what it holds, takes no more room than a pixel. */
function isUnseen(element: Element): boolean {
  const inside = [
    ...(element.shadowRoot?.querySelectorAll('*') ?? []),
    ...element.querySelectorAll('*')
  ]
  return [element, ...inside].every((each) => {
    const { width, height } = each.getBoundingClientRect()
    return width * height <= 1 || getComputedStyle(each).clipPath === 'inset(50%)'
  })
}

function copyNode(source: Node, copying: Copying): Node | null {
  if (source.nodeType === Node.TEXT_NODE) return source.cloneNode()
  if (!(source instanceof Element) || DROPPED_TAGS.has(source.tagName) || isHiddenField(source))
    return null
  if (source.shadowRoot) {
    // Such as what reads a page's new title out to those who cannot see it.
    if (isUnseen(source)) return null
    // What a component draws has style sheets of its own.
    throw new Error('A component draws part of this element.')
  }
  const replacement = copyReplacement(source, copying.shots)
  if (replacement) {
    if (replacement instanceof HTMLImageElement) copying.images++
    else copying.replaced++
    copying.copies.set(source, replacement)
    return replacement
  }
  const copy = source.cloneNode(false)
  if (!(copy instanceof Element)) return null
  copyAttributes(copy, source)
  if (copy instanceof HTMLImageElement) copying.images++
  copying.copies.set(source, copy)
  for (const child of source.childNodes) {
    const copied = copyNode(child, copying)
    if (copied) copy.append(copied)
  }
  return copy
}

/** Icons drawn from a sprite elsewhere on the page bring it with them. */
function bringSprites(copies: ReadonlyMap<Element, Element>): void {
  for (const [source, copy] of copies)
    if (source.localName === 'svg' && source.namespaceURI === SVG_NAMESPACE) bringReferences(copy)
}

/** Takes out what the site keeps on its elements for its scripts, unless a rule reads it. */
function dropUnreadData(copy: Element, css: string): void {
  for (const element of [copy, ...copy.querySelectorAll('*')])
    for (const name of element.getAttributeNames())
      if (name.startsWith('data-') && !css.includes(`[${name}`)) element.removeAttribute(name)
}

/** Lengths that follow the page's own text size, for a page that has the browser's. */
function withDefaultRem(css: string, rem: number): string {
  if (Math.abs(rem - DEFAULT_REM) < 0.01) return css
  return css.replace(
    /(?<![\w#.-])(-?(?:\d+\.?\d*|\.\d+))rem\b/g,
    (_match, value: string) => `${Number(((Number(value) * rem) / DEFAULT_REM).toFixed(4))}rem`
  )
}

/** The variables the copy reads that are set around it, with the value they have there. */
function variables(root: Element, css: string, { properties }: SourceRules): string[] {
  const style = getComputedStyle(root)
  const set = root.computedStyleMap()
  const names = new Set(
    [...css.matchAll(/var\(\s*(--(?:\\.|[\w-]|\P{ASCII})+)/gu)].map(([, name]) => name)
  )
  return [...names].flatMap((name) => {
    if (!name || /inherits:\s*false/.test(properties.get(name) ?? '')) return []
    // Set to nothing is not the same as not set, which a fallback stands in for.
    return set.has(name) ? [`${name}: ${style.getPropertyValue(name).trim()}`] : []
  })
}

/** Whether CSS names something, such as an animation, as a word of its own. */
function names(css: string, word: string): boolean {
  const at = css.indexOf(word)
  if (at === -1) return false
  return new RegExp(`(?<![\\w-])${word.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&')}(?![\\w-])`).test(css)
}

function families(copies: ReadonlyMap<Element, Element>): Set<string> {
  const stacks = new Set([...copies.keys()].map((element) => getComputedStyle(element).fontFamily))
  return new Set(
    [...stacks].flatMap((stack) =>
      stack.split(',').map((family) => family.trim().replace(/^["']|["']$/g, ''))
    )
  )
}

/**
 * The line height the root had from the page around it. One the page gives as a number follows the
 * size of each text in it, which the pixels a browser says would not.
 */
function rootLineHeight(source: Element): string {
  const own = getComputedStyle(source)
  const ratio = Number.parseFloat(own.lineHeight) / Number.parseFloat(own.fontSize)
  if (Number.isNaN(ratio)) return own.lineHeight
  for (const element of source.querySelectorAll('*')) {
    const { fontSize, lineHeight } = getComputedStyle(element)
    if (fontSize === own.fontSize) continue
    if (lineHeight === own.lineHeight) return own.lineHeight
    const follows = Math.abs(Number.parseFloat(lineHeight) - ratio * Number.parseFloat(fontSize))
    if (follows < 0.05) return String(Number(ratio.toFixed(4)))
  }
  return own.lineHeight
}

/** The element's own box, alone: as wide as on the page, and on what was behind it. */
function styleRoot(source: Element, copy: Element, shots: Shots | undefined): void {
  const declared = rootDeclarations(source, {
    wholePage: false,
    tall: false,
    backdrop: shots?.backdrop ?? null
  })
  const own = copy.getAttribute('style')?.replace(/;\s*$/, '')
  const lineHeight = `line-height: ${rootLineHeight(source)}`
  copy.setAttribute('style', [...(own ? [own] : []), lineHeight, ...declared].join('; '))
}

/**
 * What the page's body says as a page of its own: the margin a browser gives it by itself, which
 * Kalka's pages have none of, and room for all that its window scrolls.
 */
function styleBody(body: Element, copy: Element): void {
  const style = getComputedStyle(body)
  const { scrollHeight } = document.documentElement
  const box = body.getBoundingClientRect()
  const isCut = scrollHeight > innerHeight && box.bottom + scrollY + 1 < scrollHeight
  const behind = rootDeclarations(body, { wholePage: false, tall: false, backdrop: null }).filter(
    (declaration) => declaration.startsWith('background-color')
  )
  const own = copy.getAttribute('style')?.replace(/;\s*$/, '')
  const said = [
    ...(own ? [own] : []),
    `line-height: ${rootLineHeight(body)}`,
    ...behind,
    ...(style.margin === '8px' ? ['margin: 8px'] : []),
    ...(isCut ? ['height: auto', `min-height: ${scrollHeight}px`] : []),
    ...(style.overflow === 'visible' ? [] : ['overflow: visible'])
  ]
  copy.setAttribute('style', said.join('; '))
}

/** The copy's code: a whole page for its body, which only a page can hold, or a part of one. */
function code(copy: Element, sheet: string, links: readonly string[]): string {
  const head = `${links.map((link) => `${link}\n`).join('')}<style>\n${sheet}\n</style>\n`
  if (copy.localName !== 'body') return `${head}${copy.outerHTML}`
  return `<!doctype html>\n<html>\n<head>\n${head}</head>\n${copy.outerHTML}\n</html>`
}

/**
 * The element with its own HTML and CSS, or null where they cannot give what the page shows: a
 * style sheet hides its rules, a component draws part of it, or its layout needs the page around it.
 */
export async function captureSource(element: Element, shots?: Shots): Promise<Capture | null> {
  const copying: Copying = { copies: new Map(), shots, images: 0, replaced: 0 }
  // A document of its own, where nothing the copy names loads and the page sees none of it.
  const place = document.implementation.createHTMLDocument('')
  try {
    const copy = copyNode(element, copying)
    if (!(copy instanceof Element)) return null
    const isPage = element === document.body
    if (isPage) place.body.replaceWith(copy)
    else place.body.append(copy)
    const { copies } = copying
    const width = isPage
      ? document.documentElement.clientWidth
      : Math.round(element.getBoundingClientRect().width)
    const sheets = await pageSheets()
    const rules = sourceRules(sheets, element, copy, copies, width >= innerWidth * FILLS_WINDOW)
    if (isPage) styleBody(element, copy)
    else styleRoot(element, copy, shots)
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
    const written = withDefaultRem(rules.css.join('\n'), rem)
    for (const each of copies.values()) {
      const style = each.getAttribute('style')
      if (style?.includes('rem')) each.setAttribute('style', withDefaultRem(style, rem))
    }
    const kept = written + copy.outerHTML
    const around = variables(element, kept, rules).join('; ')
    const root = around ? `:where([data-kalka-source]) { ${withDefaultRem(around, rem)} }\n` : ''
    const used = kept + root
    const { faces, links } = fontFaces(families(copies))
    const css = [
      ...faces,
      ...[...rules.properties].flatMap(([name, rule]) => (names(used, name) ? [rule] : [])),
      `${root}${written}`,
      ...[...rules.keyframes].flatMap(([name, rule]) =>
        names(used, name) ? [withDefaultRem(rule, rem)] : []
      )
    ].join('\n')
    dropUnreadData(copy, css)
    copy.setAttribute('data-kalka-source', location.href)
    copy.setAttribute('data-kalka-width', String(width))
    const extra = await repaired(element, copies, css, width)
    if (!extra) return null
    bringSprites(copies)
    const sheet = [css, ...extra].join('\n').replaceAll('</', '<\\/')
    return {
      html: code(copy, sheet, links),
      layers: copies.size,
      images: copying.images,
      fonts: [...families(copies)].filter((family) => faces.some((face) => face.includes(family))),
      replaced: copying.replaced
    }
  } catch (error) {
    console.warn('Kalka Snapshot copies computed styles.', error)
    return null
  }
}
