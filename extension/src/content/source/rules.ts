// The rules of the page's style sheets that can style a copied element, as their author wrote them:
// those for a state, a pseudo-element or another width included. A selector that begins outside the
// element loses that beginning, which the copy does not have.
import { parseCSS, type CSSNode } from './parse'
import { atRest, outsideNesting, selectorEndings, selectorList } from './selectors'
import type { SheetText } from './sheets'

/** The copied elements, each with its copy. */
export type Copies = ReadonlyMap<Element, Element>

export interface SourceRules {
  css: string[]
  /** The `@keyframes` rules, by name. */
  keyframes: ReadonlyMap<string, string>
  /** The `@property` rules, by the variable they are about. */
  properties: ReadonlyMap<string, string>
}

const WIDTH_QUERY = /width|height|aspect-ratio|orientation/
const URL_VALUE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/g
/** Another browser's own: this one reads none of a rule whose selector has it. */
const FOREIGN = /::?-(?:moz|ms|o)-/

/** CSS with the addresses it names made whole. */
export function wholeURLs(css: string, base: string): string {
  return css.replace(URL_VALUE, (match, double?: string, single?: string, bare?: string) => {
    const url = double ?? single ?? bare ?? ''
    if (/^(?:data:|#|$)/.test(url)) return match
    try {
      return `url("${new URL(url, base).href}")`
    } catch {
      return match
    }
  })
}

function found(root: Element, selector: string): Element[] {
  const inside = [...root.querySelectorAll(selector)]
  return root.matches(selector) ? [root, ...inside] : inside
}

function block(prelude: string, css: readonly string[]): string[] {
  return css.length > 0 ? [`${prelude} {\n${css.join('\n')}\n}`] : []
}

/** A rule as it was, with the rules in it. */
function written({ prelude, declarations, children }: CSSNode): string {
  return `${prelude} { ${[declarations ?? '', ...children.map(written)].join(' ').trim()} }`
}

class RuleReader {
  readonly keyframes = new Map<string, string>()
  readonly properties = new Map<string, string>()
  readonly #known = new Map<string, string | null>()

  constructor(
    private readonly root: Element,
    private readonly copy: Element,
    private readonly copies: Copies,
    /** Whether the copy is as wide as its window, so that rules for other widths still hold. */
    private readonly fillsWindow: boolean
  ) {}

  /** What a selector is in the copy; null where it is about none of the copied elements. */
  private selector(written: string): string | null {
    const known = this.#known.get(written)
    if (known !== undefined) return known
    const kept = this.keptSelector(written)
    this.#known.set(written, kept)
    return kept
  }

  private keptSelector(written: string): string | null {
    try {
      const wanted = new Set(
        found(this.root, atRest(written)).flatMap((element) => this.copies.get(element) ?? [])
      )
      if (wanted.size === 0) return null
      const isSame = (ending: string) => {
        const styled = found(this.copy, atRest(ending))
        return styled.length === wanted.size && styled.every((element) => wanted.has(element))
      }
      return selectorEndings(written).find(isSame) ?? null
    } catch {
      // Not a selector this browser reads, so the page shows nothing of its rule either.
      return null
    }
  }

  private styleRule(node: CSSNode, base: string, parent?: string): string[] {
    if (FOREIGN.test(node.prelude)) return []
    const selector = parent ? outsideNesting(node.prelude, parent) : node.prelude
    const own = this.declared(selector, node.declarations, base)
    return [...own, ...this.rules(node.children, base, selector)]
  }

  private declared(selector: string, declarations: string | null, base: string): string[] {
    if (!declarations) return []
    const kept = selectorList(selector).flatMap((part) => this.selector(part) ?? [])
    return kept.length > 0 ? [`${kept.join(', ')} { ${wholeURLs(declarations, base)} }`] : []
  }

  private mediaRule(query: string, css: () => string[]): string[] {
    if (/^\s*print\b/.test(query)) return []
    if (this.fillsWindow || !WIDTH_QUERY.test(query)) return block(`@media ${query}`, css())
    // An element narrower than its page would meet the rules of a narrower page.
    return matchMedia(query).matches ? css() : []
  }

  private layerRule(names: string, node: CSSNode, css: () => string[]): string[] {
    const layer = `@layer ${names}`.trim()
    const inside = node.declarations === null ? [] : css()
    // An empty layer still says where the ones after it come.
    return inside.length === 0 && names ? [`${layer};`] : block(layer, inside)
  }

  /** A rule of its own kind, such as `@media`, inside the rule about `parent` if any. */
  private atRule(node: CSSNode, base: string, parent?: string): string[] {
    const [, name = '', rest = ''] = /^@([\w-]+)\s*([\s\S]*)$/.exec(node.prelude) ?? []
    const css = () => [
      ...(parent ? this.declared(parent, node.declarations, base) : []),
      ...this.rules(node.children, base, parent)
    ]
    const whole = () => wholeURLs(written(node), base)
    switch (name) {
      case 'media':
        return this.mediaRule(rest, css)
      case 'supports':
        return CSS.supports(rest) ? css() : []
      case 'container':
        return block(node.prelude, css())
      case 'layer':
        return this.layerRule(rest, node, css)
      case 'keyframes':
      case '-webkit-keyframes':
        this.keyframes.set(rest.replace(/^["']|["']$/g, ''), whole())
        return []
      case 'property':
        this.properties.set(rest, whole())
        return []
      default:
        return []
    }
  }

  private rules(nodes: readonly CSSNode[], base: string, parent?: string): string[] {
    return nodes.flatMap((node) =>
      node.prelude.startsWith('@')
        ? this.atRule(node, base, parent)
        : this.styleRule(node, base, parent)
    )
  }

  sheet({ css, base, media, layer }: SheetText): string[] {
    const read = () => {
      const rules = this.rules(parseCSS(css), base)
      return layer === null ? rules : block(`@layer ${layer}`.trim(), rules)
    }
    return media ? this.mediaRule(media, read) : read()
  }
}

/** The rules that style `root` and what it holds, `copies` having the copy of each. */
export function sourceRules(
  sheets: readonly SheetText[],
  root: Element,
  copy: Element,
  copies: Copies,
  fillsWindow: boolean
): SourceRules {
  const reader = new RuleReader(root, copy, copies, fillsWindow)
  const css = sheets.flatMap((sheet) => reader.sheet(sheet))
  return { css, keyframes: reader.keyframes, properties: reader.properties }
}
