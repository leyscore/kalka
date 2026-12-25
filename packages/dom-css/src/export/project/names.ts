import { claimName, identifierName } from '#dom-css/names'
import { camelCase, upperFirst } from 'es-toolkit/string'

import { attributeWords } from '../markup-text'
import { everyNode, plainValue } from './nodes'
import { CHILDREN, type ProjectElement } from './types'

/** What a tag is called where its element holds the words of a prop. */
const WORDS: Partial<Record<string, string>> = {
  a: 'label',
  button: 'label',
  label: 'label',
  span: 'label',
  p: 'text',
  time: 'date',
  li: 'item',
  blockquote: 'quote',
  figcaption: 'caption',
  small: 'note',
  strong: 'highlight'
}

/** What a tag is called where its element holds the markup of a prop. */
const CONTENTS: Partial<Record<string, string>> = { ...WORDS, ul: 'items', ol: 'items' }

const HEADING = /^h[1-6]$/

/** What an attribute is called as a prop of the component whose element has it. */
const ATTRIBUTES: Partial<Record<string, string>> = {
  src: 'image',
  srcset: 'imageSet',
  datetime: 'dateTime',
  d: 'path'
}

/** Words that JavaScript or React keep for themselves, of those a design could use for a name. */
const RESERVED = new Set(
  'break case catch class const continue default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static await package private public interface key ref'.split(
    ' '
  )
)

/** A class that says how something looks, as Tailwind's do, and not what it is. */
const UTILITY =
  /[:[\]/!]|\d|^-|^(?:absolute|relative|fixed|sticky|static|block|inline|flex|grid|hidden|contents|container|group|peer|italic|uppercase|lowercase|capitalize|underline|truncate|antialiased|border|rounded|shadow|transition|isolate)$|^(?:flex|inline|grid|items|justify|content|self|place|space|gap|text|font|position|leading|tracking|bg|border|rounded|shadow|ring|outline|overflow|object|opacity|cursor|select|pointer|whitespace|break|mx|my|mt|mb|ml|mr|px|py|pt|pb|pl|pr|min|max|w|h|z|size|sr|not|aspect|order|col|row|transition|duration|ease|animate|backdrop|list|divide|line)-/

/** The classes that name an element, each without the number that tells it from others. */
function namingClasses({ attributes }: ProjectElement): string[] {
  const words = attributeWords(plainValue(attributes.class)).map((word) =>
    word.replace(/-\d+$/, '')
  )
  return words.filter((word) => /[a-z]/i.test(word) && !UTILITY.test(word))
}

/** The first class that names an element. */
export function namingClass(element: ProjectElement): string | undefined {
  return namingClasses(element).at(0)
}

/** Words for how something is laid out, which say nothing of what it is. */
const LAYOUTS = new Set(['section', 'box', 'stack', 'row', 'column', 'wrapper', 'shared', 'main'])

/** What an element is called for what it is, and not for how it is laid out: its class or its id. */
export function ownName(element: ProjectElement): string | undefined {
  const named = namingClasses(element).find((word) => !LAYOUTS.has(word))
  if (named) return named
  const id = plainValue(element.attributes.id)
  return id && !/\d/.test(id) ? id : undefined
}

/** How many words of a title name what it is the title of. */
const TITLE_WORDS = 4

/** The start of the first heading in an element, when it can name a file. */
export function headingWords(element: ProjectElement): string | undefined {
  for (const node of everyNode([element])) {
    if (node.type !== 'element' || !HEADING.test(node.tag)) continue
    const texts = [...everyNode(node.children)].flatMap((own) =>
      own.type === 'text' ? own.text.normalize('NFKD').replaceAll(/\p{M}/gu, '') : []
    )
    const words = texts.join(' ').match(/\w+/g) ?? []
    return /^[a-z]/i.test(words[0] ?? '') ? words.slice(0, TITLE_WORDS).join(' ') : undefined
  }
  return undefined
}

function wordsName(element: ProjectElement): string {
  const named = namingClass(element)
  if (HEADING.test(element.tag)) return 'title'
  if (named && (element.tag === 'span' || element.tag === 'div')) return named
  return WORDS[element.tag] ?? named ?? 'text'
}

/** Names the props of one component, each once. */
export class PropNames {
  readonly #taken = new Set<string>()

  /** The name `wanted` as an identifier no other prop has. */
  claim(wanted: string): string {
    const name = camelCase(wanted).replaceAll(/[^A-Za-z0-9]/g, '')
    const base = /^[a-z]/i.test(name) ? name : 'text'
    return claimName(RESERVED.has(base) ? `${base}Value` : base, this.#taken)
  }

  words(parent: ProjectElement | null): string {
    return parent ? wordsName(parent) : 'text'
  }

  attribute(element: ProjectElement, name: string, isRoot: boolean): string {
    const own = name === 'class' ? 'className' : (ATTRIBUTES[name] ?? name)
    if (isRoot || name === 'href' || name === 'src') return own
    const { tag } = element
    const of = tag === 'img' ? 'image' : (namingClass(element) ?? tag)
    return `${of}${upperFirst(name)}`
  }

  /** The markup of the component's first such place goes between its tags. */
  content(parent: ProjectElement | null): string {
    if (!this.#taken.has(CHILDREN)) return this.claim(CHILDREN)
    if (!parent) return this.claim('content')
    return this.claim(namingClass(parent) ?? CONTENTS[parent.tag] ?? 'content')
  }
}

const TAG_NAMES: Partial<Record<string, string>> = {
  a: 'Link',
  li: 'Item',
  nav: 'Navigation',
  aside: 'Sidebar',
  tr: 'Row',
  div: 'Block'
}

/** What the files that a framework's writer adds import or declare, in lower case. */
const WRITERS_OWN = ['layout', 'route', 'outlet', 'scripts', 'headcontent', 'pagescript']

/** Names the files of components, which some disks do not tell apart by case. */
export class ComponentNames {
  readonly #taken = new Set(WRITERS_OWN)

  claim(wanted: string): string {
    const name = identifierName(wanted.normalize('NFKD').replaceAll(/[^\w\s-]/g, ''), 'Component')
    return claimName(name, this.#taken, { key: (taken) => taken.toLowerCase() })
  }

  /** A name for what an element is: its class, its id or its title, or else its tag. */
  claimFor(element: ProjectElement): string {
    const wanted = ownName(element) ?? headingWords(element) ?? namingClass(element)
    return this.claim(wanted ?? TAG_NAMES[element.tag] ?? element.tag)
  }
}
