import { attributeWords } from '#dom-css/export/markup-text'
import { parseStyleDeclarations, stripComments } from '#dom-css/import/declarations'
import { compact } from 'es-toolkit/array'

import { attributeOf, everyNode, isBlank, plainValue } from '../nodes'
import { outerRules } from '../sheets'
import { namesOf, RULE } from '../spaces'
import type { ProjectElement, ProjectNode, ProjectUse, ProjectValue, SiteProject } from '../types'

/** Tags that are a block on lines of its own, unless a rule says otherwise. */
const BLOCKS = new Set(
  (
    'address article aside blockquote body details div dl dd dt fieldset figcaption figure footer ' +
    'form h1 h2 h3 h4 h5 h6 header hr li main nav ol p section summary table tbody td tfoot th ' +
    'thead tr ul'
  ).split(' ')
)

/** What takes no place in a line, so that the spaces on its two sides are one. */
const UNSEEN = new Set(['script', 'style', 'template', 'link', 'meta', 'noscript'])

/** CSS in a `style` attribute that `maybeInLine` would have to look into. */
const MAY_LEAVE =
  /(?:^|[;\s])(?:display\s*:\s*(?:inline|none|contents)|position\s*:\s*(?:absolute|fixed)|float\s*:)/

/** Tags in which only other tags have a place. */
const ONLY_TAGS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'colgroup', 'select'])

const BLOCK_DISPLAY = /^(?:block|flow-root|flex|grid|list-item|table)$/
const AWAY = /^(?:absolute|fixed)$/
const LINES_UP = /^(?:flex|grid|inline-flex|inline-grid)$/
/** A selector for one name alone, such as `.row`. */
const ONE_NAME = /^(?:\.(?:\\.|[\w-])+|[a-z][\w-]*)$/i

interface Rule {
  selectors: string[]
  declared: Declared
}

type Declared = Readonly<Record<string, string | undefined>>

const readRule = (selectors: string, declarations: string): Rule => ({
  selectors: selectors.split(',').map((selector) => selector.trim()),
  declared: parseStyleDeclarations(declarations)
})

/** Every rule of a sheet, wherever it is, with its own declarations only. */
function rulesOf(sheet: string): Rule[] {
  const rules: Rule[] = []
  let rest = stripComments(sheet)
  // From the inside out: once the rules in it are gone, what is around them reads as one too.
  for (let before = ''; before !== rest;) {
    before = rest
    rest = rest.replaceAll(RULE, (_, selectors: string, declarations: string) => {
      rules.push(readRule(selectors, declarations))
      return ''
    })
  }
  return rules
}

/** The rules that hold whatever the window or the page, those in a layer included. */
function alwaysOn(sheet: string): Rule[] {
  return outerRules(stripComments(sheet)).flatMap((rule): Rule[] => {
    const open = rule.indexOf('{')
    const inside = rule.slice(open + 1, rule.lastIndexOf('}'))
    if (/^@layer\b/.test(rule) && open !== -1) return alwaysOn(inside)
    return rule.startsWith('@') ? [] : [readRule(rule.slice(0, open), inside.replaceAll(RULE, ''))]
  })
}

/** What the last part of a selector goes by: a tag, a class with its dot, an id with its hash. */
const lastNames = (selector: string): string[] => [
  ...namesOf(selector),
  ...(/(?:^|[\s>+~])[^\s>+~#]*(#[\w-]+)[^\s>+~]*$/.exec(selector)?.slice(1) ?? [])
]

/** Whether some CSS may take a block out of the lines that others are on, or put it in one. */
function maybeInLine({ display, position, float }: Declared): boolean {
  if (display && !BLOCK_DISPLAY.test(display)) return true
  return /absolute|fixed/.test(position ?? '') || (float ?? 'none') !== 'none'
}

/**
 * Which spaces between elements draw something. The others are left out of JSX, where one that
 * stays has to be written as `{" "}`: next to a block, or where flex or grid places everything.
 */
export class DrawnSpaces {
  readonly #components: ReadonlyMap<string, readonly ProjectNode[]>
  /** Names that a rule may take out of the blocks. */
  readonly #unsure = new Set<string>()
  /** Names that a rule may have run on in the lines around them, so that no line starts in them. */
  readonly #running = new Set<string>()
  /** Names of what is placed on its own, and those that some rule puts back among the rest. */
  readonly #away = new Set<string>()
  readonly #back = new Set<string>()
  /** Names that lay out what they hold with flex or grid. */
  readonly #lining = new Set<string>()
  /** Names that some rule has lay it out in another way. */
  readonly #changing = new Set<string>()
  /** What the uses of each component give its props, by component and prop. */
  readonly #given = new Map<string, Set<string> | null>()
  /** The component whose markup is being written, when it is one's. */
  within: string | undefined
  /** Whether some rule could be about any element, or is not known. */
  #anyUnsure: boolean

  constructor({ components, css, pages, layout }: SiteProject) {
    this.#components = new Map(components.map(({ name, tree }) => [name, tree]))
    const all = [layout.head, layout.tree, ...pages.flatMap(({ head, body }) => [head, body])]
    this.#anyUnsure = all.some((nodes) => [...everyNode(nodes)].some(bringsRules))
    for (const node of everyNode([...all, ...components.map(({ tree }) => tree)].flat()))
      if (node.type === 'use') this.#collect(node)
    const sheets = compact([css, ...pages.map((page) => page.css)])
    const inner = all
      .concat(components.map(({ tree }) => tree))
      .flatMap((nodes) =>
        [...everyNode(nodes)].flatMap((node) =>
          node.type === 'element' && node.tag === 'style' ? textOf(node) : []
        )
      )
    for (const sheet of new Set([...sheets, ...inner])) this.#read(sheet)
  }

  #collect({ component, props }: ProjectUse): void {
    for (const [name, value] of Object.entries(props)) {
      const key = `${component}.${name}`
      const known = this.#given.get(key) ?? (this.#given.has(key) ? null : new Set<string>())
      this.#given.set(key, typeof value === 'string' ? (known?.add(value) ?? null) : null)
    }
  }

  /** Everything a value may be, put together, or nothing when that is not known. */
  #allOf(value: ProjectValue | undefined): string | undefined {
    if (value === undefined) return ''
    if (typeof value === 'string') return value
    if ('by' in value) return [...value.values.values()].join(' ')
    return [...(this.#given.get(`${this.within}.${value.prop}`) ?? [])].join(' ') || undefined
  }

  #read(sheet: string): void {
    for (const { selectors, declared } of rulesOf(sheet))
      for (const selector of selectors)
        if (!/::|:(?:before|after)\b/.test(selector)) this.#doubt(selector, declared)
    for (const { selectors, declared } of alwaysOn(sheet))
      for (const selector of selectors) {
        if (!ONE_NAME.test(selector)) continue
        if (LINES_UP.test(declared.display ?? '')) this.#lining.add(selector)
        if (AWAY.test(declared.position ?? '')) this.#away.add(selector)
      }
  }

  /** Notes what a rule may change, on some page or in some window. */
  #doubt(selector: string, declared: Declared): void {
    const { display, position } = declared
    const names = lastNames(selector)
    const note = (kept: Set<string>) => names.forEach((name) => kept.add(name))
    if (maybeInLine(declared)) {
      note(this.#unsure)
      // One for elements that have an attribute is about those that `#isBlock` leaves out.
      this.#anyUnsure ||= names.length === 0 && !/^\[(?:hidden|popover|open)/.test(selector)
    }
    if (display === 'inline' || display === 'contents') note(this.#running)
    if (display !== undefined && !LINES_UP.test(display)) note(this.#changing)
    if (position !== undefined && !AWAY.test(position)) note(this.#back)
  }

  #names({ tag, attributes }: ProjectElement): string[] {
    const classes = attributeWords(this.#allOf(attributes.class))
    const id = plainValue(attributes.id)
    return [tag, ...classes.map((name) => `.${name}`), ...(id ? [`#${id}`] : [])]
  }

  /** Asks something of the one element that a component draws. */
  #inUse({ component }: ProjectUse, ask: (root: ProjectNode) => boolean): boolean {
    const tree = this.#components.get(component) ?? []
    const around = this.within
    this.within = component
    const answer = tree.length === 1 && ask(tree[0])
    this.within = around
    return answer
  }

  #isBlock(node: ProjectNode | undefined): boolean {
    if (node?.type === 'use') return this.#inUse(node, (root) => this.#isBlock(root))
    if (node?.type !== 'element') return false
    if (node.tag === 'br') return true
    const { class: classes, style, id = '' } = node.attributes
    const css = typeof style === 'object' && 'by' in style ? undefined : this.#allOf(style)
    const isKnown =
      !this.#anyUnsure &&
      BLOCKS.has(node.tag) &&
      this.#allOf(classes) !== undefined &&
      css !== undefined &&
      typeof id === 'string' &&
      !('hidden' in node.attributes || 'popover' in node.attributes)
    if (!isKnown || MAY_LEAVE.test(css)) return false
    return !this.#names(node).some((name) => this.#unsure.has(name))
  }

  /** Whether a node is placed on its own, and takes no place in a line. */
  #isAway(node: ProjectNode): boolean {
    if (node.type === 'use') return this.#inUse(node, (root) => this.#isAway(root))
    if (node.type !== 'element') return false
    if (UNSEEN.has(node.tag)) return true
    if (this.#anyUnsure || typeof (attributeOf(node, 'class') ?? '') !== 'string') return false
    const inline = parseStyleDeclarations(plainValue(attributeOf(node, 'style')))
    if ('position' in inline) return AWAY.test(inline.position)
    const names = this.#names(node)
    return names.some((name) => this.#away.has(name)) && !names.some((name) => this.#back.has(name))
  }

  /** Whether what an element holds is on lines of its own. */
  #holdsLines(parent: ProjectElement | null): boolean {
    if (!parent) return false
    if (this.#isBlock(parent)) return true
    const style = attributeOf(parent, 'style')
    if (this.#anyUnsure || this.#allOf(attributeOf(parent, 'class')) === undefined) return false
    if (typeof (style ?? '') !== 'string') return false
    const { display = '' } = parseStyleDeclarations(plainValue(style))
    if (/^(?:inline|contents)$/.test(display)) return false
    return BLOCKS.has(parent.tag) && !this.#names(parent).some((name) => this.#running.has(name))
  }

  #linesUp(parent: ProjectElement | null): boolean {
    if (!parent) return false
    if (ONLY_TAGS.has(parent.tag)) return true
    const style = attributeOf(parent, 'style')
    if (style !== undefined && typeof style !== 'string') return false
    const inline = parseStyleDeclarations(plainValue(style))
    if ('display' in inline) return LINES_UP.test(inline.display)
    if (this.#anyUnsure) return false
    if (typeof (attributeOf(parent, 'class') ?? '') !== 'string') return false
    const names = this.#names(parent)
    return (
      names.some((name) => this.#lining.has(name)) &&
      !names.some((name) => this.#changing.has(name))
    )
  }

  /** Whether a line starts after the nodes before a place, the nearest of them first. */
  #startsLine(before: readonly ProjectNode[], parent: ProjectElement | null): boolean {
    const next = before.find((node) => !isBlank(node) && !this.#isAway(node))
    return next ? this.#isBlock(next) : this.#holdsLines(parent)
  }

  /** Whether a line ends before the nodes after a place. What is placed on its own may be there. */
  #endsLine(after: readonly ProjectNode[], parent: ProjectElement | null): boolean {
    const next = after.find(
      (node) => !isBlank(node) && (node.type !== 'element' || !UNSEEN.has(node.tag))
    )
    return next ? this.#isBlock(next) : this.#holdsLines(parent)
  }

  /** What a list draws: its nodes without comments, and without the spaces nobody would see. */
  drawn(nodes: readonly ProjectNode[], parent: ProjectElement | null): ProjectNode[] {
    const list = nodes.filter(({ type }) => type !== 'comment')
    const linesUp = this.#linesUp(parent)
    return list.flatMap((node, at): ProjectNode[] => {
      if (node.type !== 'text') return [node]
      const before = list.slice(0, at).toReversed()
      const after = list.slice(at + 1)
      const startsLine = () => linesUp || this.#startsLine(before, parent)
      const endsLine = () => linesUp || this.#endsLine(after, parent)
      if (isBlank(node)) return startsLine() || endsLine() ? [] : [{ type: 'text', text: ' ' }]
      let text = node.text.replaceAll(/[ \t\n\f\r]+/g, ' ')
      if (text.startsWith(' ') && startsLine()) text = text.slice(1)
      if (text.endsWith(' ') && endsLine()) text = text.slice(0, -1)
      return [{ type: 'text', text }]
    })
  }
}

const textOf = ({ children }: ProjectElement): string =>
  children.map((child) => (child.type === 'text' ? child.text : '')).join('')

/** Whether a node loads rules that only the browser will know, or a script that may write some. */
function bringsRules(node: ProjectNode): boolean {
  if (node.type !== 'element') return false
  if (node.tag === 'script') return 'src' in node.attributes
  return node.tag === 'link' && /stylesheet/i.test(plainValue(node.attributes.rel) ?? '')
}
