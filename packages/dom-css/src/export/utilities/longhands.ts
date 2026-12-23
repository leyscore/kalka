import { SIDES } from '#dom-css/sides'
import valueParser from 'postcss-value-parser'

/** A property and its value. */
export type Said = readonly [property: string, value: string]

const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const

/** What the parts of a shorthand are when it leaves them out, for those no element inherits. */
export const INITIAL: Readonly<Record<string, string>> = {
  'background-attachment': 'scroll',
  'background-clip': 'border-box',
  'background-color': 'transparent',
  'background-image': 'none',
  'background-origin': 'padding-box',
  'background-position': '0% 0%',
  'background-repeat': 'repeat',
  'background-size': 'auto',
  bottom: 'auto',
  'flex-basis': 'auto',
  'flex-direction': 'row',
  'flex-grow': '0',
  'flex-shrink': '1',
  'flex-wrap': 'nowrap',
  left: 'auto',
  'outline-color': 'currentcolor',
  'outline-style': 'none',
  'outline-width': 'medium',
  right: 'auto',
  'text-decoration-color': 'currentcolor',
  'text-decoration-line': 'none',
  'text-decoration-style': 'solid',
  'text-decoration-thickness': 'auto',
  top: 'auto'
}

const LINE_STYLES = new Set(
  'none hidden dotted dashed solid double groove ridge inset outset auto'.split(' ')
)
const WIDTH = /^(?:thin|medium|thick|[-+.\d]|(?:calc|min|max|clamp)\()/i
const EVERYWHERE = /^(?:inherit|initial|unset|revert|revert-layer)$/i

/** The words of a value, spaces and commas in brackets left alone; a `/` is one. */
export function wordsOf(value: string): string[] {
  const words = ['']
  for (const node of valueParser(value).nodes) {
    if (node.type === 'space') words.push('')
    else if (node.type === 'div' && node.value === '/') words.push('/', '')
    else words[words.length - 1] += valueParser.stringify(node)
  }
  return words.filter((word) => word !== '')
}

/** Whether a value names a variable outside any function, which can stand for several words. */
const isOpen = (words: readonly string[]) => words.some((word) => /^var\(/i.test(word))

/** One to four values as the four sides or corners they are for. */
function fourOf(words: readonly string[]): string[] {
  const [first, second = first, third = first, fourth = second] = words
  return [first, second, third, fourth]
}

type Split = (words: string[], property: string) => Said[] | null

const sides =
  (name: (side: (typeof SIDES)[number]) => string): Split =>
  (words) => {
    if (words.length > 4 || (words.length === 1 && isOpen(words))) return null
    const four = fourOf(words)
    return SIDES.map((side, at) => [name(side), four[at]])
  }

const pair =
  (first: string, second: string): Split =>
  (words) =>
    words.length > 2 || (words.length === 1 && isOpen(words))
      ? null
      : [
          [first, words[0]],
          [second, words[1] ?? words[0]]
        ]

/** `1px solid red`, in any order; none for one with a variable that could be any of them. */
function lineOf(words: readonly string[]): { width: string; style: string; color: string } | null {
  if (words.length > 3) return null
  if (words.length === 1 && EVERYWHERE.test(words[0]))
    return { width: words[0], style: words[0], color: words[0] }
  const isStyle = (word: string) => LINE_STYLES.has(word.toLowerCase())
  const style = words.findLast(isStyle)
  const width = words.findLast((word) => !isStyle(word) && WIDTH.test(word))
  const rest = words.filter((word) => !isStyle(word) && !WIDTH.test(word))
  if (rest.length > 1 || (isOpen(rest) && (width === undefined || style === undefined))) return null
  return { width: width ?? 'medium', style: style ?? 'none', color: rest.at(0) ?? 'currentcolor' }
}

const line =
  (names: readonly string[]): Split =>
  (words) => {
    const said = lineOf(words)
    if (!said) return null
    const width = said.style === 'none' && names[0].startsWith('border') ? '0' : said.width
    return names.flatMap((name): Said[] => [
      [`${name}-width`, width],
      [`${name}-style`, said.style],
      [`${name}-color`, said.color]
    ])
  }

const FONT_STYLE = /^(?:italic|oblique)$/i
const FONT_WEIGHT = /^(?:bold|bolder|lighter|\d{1,4})$/i

function font(words: string[], property: string): Said[] | null {
  if (words.length === 1) return EVERYWHERE.test(words[0]) ? fontAs(words[0]) : null
  const said = { 'font-style': 'normal', 'font-weight': 'normal' }
  let at = 0
  for (; at < words.length; at++) {
    if (FONT_STYLE.test(words[at])) said['font-style'] = words[at]
    else if (FONT_WEIGHT.test(words[at])) said['font-weight'] = words[at]
    else if (words[at] !== 'normal') break
  }
  const size = words[at]
  if (
    !size ||
    isOpen([size]) ||
    !/^(?:[.\d]|calc|min|max|clamp|x*-?(?:small|large)|medium)/.test(size)
  )
    return null
  const spaced = words[at + 1] === '/'
  const family = words.slice(at + (spaced ? 3 : 1)).join(' ')
  if (!family || property !== 'font') return null
  return [
    ...Object.entries(said),
    ['font-size', size],
    ['line-height', spaced ? words[at + 2] : 'normal'],
    ['font-family', family]
  ]
}

const fontAs = (value: string): Said[] =>
  ['font-style', 'font-weight', 'font-size', 'line-height', 'font-family'].map((name) => [
    name,
    value
  ])

const IMAGE = /^(?:url|image-set|cross-fade|[-\w]*gradient)\(/i
const REPEAT = /^(?:repeat(?:-[xy])?|no-repeat|space|round)$/i
const PLACE = /^(?:center|top|right|bottom|left|[-+.\d]|calc\()/i

/** What one layer of a background says; none for several, and for what is not known by its look. */
function background(words: string[]): Said[] | null {
  if (words.some((word) => word.replace(/\([\s\S]*\)/, '').includes(','))) return null
  const said: Record<string, string[]> = {}
  const add = (name: string, word: string) => (said[`background-${name}`] ??= []).push(word)
  const slash = words.indexOf('/')
  for (const [at, word] of words.entries()) {
    if (word === '/') continue
    if (
      slash !== -1 &&
      at > slash &&
      at <= slash + 2 &&
      /^(?:cover|contain|auto|[.\d]|calc\()/i.test(word)
    )
      add('size', word)
    else if (IMAGE.test(word)) add('image', word)
    else if (REPEAT.test(word)) add('repeat', word)
    else if (PLACE.test(word)) add('position', word)
    else if (/^(?:scroll|fixed|local)$/i.test(word)) add('attachment', word)
    else if (/^(?:border|padding|content|text)-?(?:box)?$/i.test(word)) return null
    else if (word !== 'none') add('color', word)
  }
  // A variable can stand for a picture as well as for a color.
  if ((said['background-color']?.length ?? 0) > 1 || isOpen(words)) return null
  return Object.entries(INITIAL)
    .filter(([name]) => name.startsWith('background-'))
    .map(([name, initial]) => [name, said[name]?.join(' ') ?? initial])
}

function flex(words: string[]): Said[] | null {
  const as = (grow: string, shrink: string, basis: string): Said[] => [
    ['flex-grow', grow],
    ['flex-shrink', shrink],
    ['flex-basis', basis]
  ]
  if (isOpen(words) || words.length > 3) return null
  if (words.length === 1) {
    if (words[0] === 'none') return as('0', '0', 'auto')
    if (words[0] === 'auto') return as('1', '1', 'auto')
    if (words[0] === 'initial') return as('0', '1', 'auto')
    if (EVERYWHERE.test(words[0])) return null
  }
  const numbers = words.filter((word) => /^[.\d]+$/.test(word))
  const basis = words.find((word) => !/^[.\d]+$/.test(word))
  // `flex: 1 1 0` has a third number, which is the basis.
  return as(numbers.at(0) ?? '1', numbers.at(1) ?? '1', basis ?? numbers.at(2) ?? '0%')
}

function textDecoration(words: string[]): Said[] | null {
  if (isOpen(words)) return null
  if (words.length === 1 && EVERYWHERE.test(words[0])) return null
  const lines = words.filter((word) => /^(?:none|underline|overline|line-through)$/i.test(word))
  const styles = words.filter((word) => /^(?:solid|double|dotted|dashed|wavy)$/i.test(word))
  const widths = words.filter((word) => /^(?:auto|from-font|[.\d]|calc\()/i.test(word))
  const known = new Set([...lines, ...styles, ...widths])
  const colors = words.filter((word) => !known.has(word))
  if (colors.length > 1) return null
  return [
    ['text-decoration-line', lines.join(' ') || 'none'],
    ['text-decoration-style', styles[0] ?? 'solid'],
    ['text-decoration-color', colors[0] ?? 'currentcolor'],
    ['text-decoration-thickness', widths[0] ?? 'auto']
  ]
}

function flexFlow(words: string[]): Said[] | null {
  if (isOpen(words)) return null
  const wrap = words.find((word) => word.includes('wrap'))
  const direction = words.find((word) => !word.includes('wrap'))
  return [
    ['flex-direction', direction ?? 'row'],
    ['flex-wrap', wrap ?? 'nowrap']
  ]
}

const SPLITS: Readonly<Record<string, Split>> = {
  margin: sides((side) => `margin-${side}`),
  padding: sides((side) => `padding-${side}`),
  inset: sides((side) => side),
  'border-width': sides((side) => `border-${side}-width`),
  'border-style': sides((side) => `border-${side}-style`),
  'border-color': sides((side) => `border-${side}-color`),
  border: line(SIDES.map((side) => `border-${side}`)),
  ...Object.fromEntries(SIDES.map((side) => [`border-${side}`, line([`border-${side}`])])),
  outline: line(['outline']),
  'border-radius': (words) => {
    if (words.includes('/') || (words.length === 1 && isOpen(words))) return null
    const four = fourOf(words)
    return CORNERS.map((corner, at) => [`border-${corner}-radius`, four[at]])
  },
  'margin-inline': pair('margin-left', 'margin-right'),
  'margin-block': pair('margin-top', 'margin-bottom'),
  'padding-inline': pair('padding-left', 'padding-right'),
  'padding-block': pair('padding-top', 'padding-bottom'),
  'inset-inline': pair('left', 'right'),
  'inset-block': pair('top', 'bottom'),
  gap: pair('row-gap', 'column-gap'),
  overflow: pair('overflow-x', 'overflow-y'),
  'place-items': pair('align-items', 'justify-items'),
  'place-content': pair('align-content', 'justify-content'),
  'place-self': pair('align-self', 'justify-self'),
  'flex-flow': flexFlow,
  'text-decoration': textDecoration,
  background,
  flex,
  font
}

/** Names older pages give to properties that have been named since. */
const RENAMED: Readonly<Record<string, string>> = {
  'grid-gap': 'gap',
  'grid-row-gap': 'row-gap',
  'grid-column-gap': 'column-gap',
  'word-wrap': 'overflow-wrap'
}

/** Sides named by how text runs, where it runs from left to right and down the page. */
const TURNED: Readonly<Record<string, string>> = Object.fromEntries(
  ['margin', 'padding', 'inset'].flatMap((name) =>
    [
      ['block-start', 'top'],
      ['block-end', 'bottom'],
      ['inline-start', 'left'],
      ['inline-end', 'right']
    ].map(([logical, side]) => [`${name}-${logical}`, name === 'inset' ? side : `${name}-${side}`])
  )
)

const BY_TEXT = /^(?:margin|padding|inset)-(?:block|inline)/

/**
 * What a declaration sets, by the properties that no other shorthand sets part of; the declaration
 * itself when it cannot be told apart, as with one that holds a variable. In a page whose text
 * can run another way, `isTurned`, sides named by how it runs stay so.
 */
export function longhands(name: string, value: string, isTurned = false): readonly Said[] {
  if (name.startsWith('--')) return [[name, value]]
  const known = RENAMED[name.toLowerCase()] ?? name.toLowerCase()
  const property = isTurned ? known : (TURNED[known] ?? known)
  const said = value.replaceAll(/\s+/g, ' ')
  const isWhole = isTurned && BY_TEXT.test(property)
  if (isWhole || !Object.hasOwn(SPLITS, property)) return [[property, said]]
  // One variable on every side is as good as told apart, and stays one utility.
  return SPLITS[property](wordsOf(said), property) ?? [[property, said]]
}

/** Shorthands left whole when they cannot be told apart, and those never told apart. */
const WHOLE = [
  ...Object.keys(SPLITS),
  'animation',
  'border-image',
  'columns',
  'container',
  'grid',
  'grid-area',
  'grid-column',
  'grid-row',
  'grid-template',
  'list-style',
  'mask',
  'scroll-margin',
  'scroll-padding',
  'transition'
]

const PARTS = new Map(
  WHOLE.map((name): [string, ReadonlySet<string>] => {
    const zeros = Object.hasOwn(SPLITS, name)
      ? (SPLITS[name](name === 'font' ? ['1px', 'a'] : ['0', '0'], name) ?? [])
      : []
    return [name, new Set(zeros.map(([part]) => part))]
  })
)

/** Whether a shorthand left whole sets a property among others. */
export function holds(shorthand: string, property: string): boolean {
  const parts = PARTS.get(shorthand)
  if (!parts || shorthand === property || BY_TEXT.test(shorthand)) return false
  if (parts.size > 0) return parts.has(property)
  if (shorthand === 'grid-area') return /^grid-(?:row|column)/.test(property)
  if (shorthand === 'columns') return /^column-(?:width|count)$/.test(property)
  return property.startsWith(`${shorthand}-`)
}

/** `margin`, for any of its sides however they are named. */
const familyOf = (name: string) => {
  const family = /^(margin|padding|inset|top|right|bottom|left)(?:-|$)/.exec(name)?.[1]
  return family && ['margin', 'padding'].includes(family) ? family : family && 'inset'
}

/** Whether one is a side by how text runs and the other may be the same one by its place. */
export function crosses(a: string, b: string): boolean {
  return (
    BY_TEXT.test(a) !== BY_TEXT.test(b) && familyOf(a) !== undefined && familyOf(a) === familyOf(b)
  )
}

/** Whether setting one property can change what the other sets. */
export const overlaps = (a: string, b: string): boolean =>
  a === b || holds(a, b) || holds(b, a) || crosses(a, b)
