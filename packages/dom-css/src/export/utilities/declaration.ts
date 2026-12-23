import { attributeWords } from '#dom-css/export/markup-text'
import { SIDES } from '#dom-css/sides'
import { twirl } from 'twirlwind'

import { plain } from './browser'
import type { Said } from './longhands'

/**
 * Properties whose utility sets more than they do, or merges with others in a way CSS does not:
 * `text-sm` has a line height, and `rotate-3` is not what `transform` sets.
 */
const AS_WRITTEN =
  /^(?:transform|clip-path|shape-.*|transition.*|animation.*|(?:backdrop-)?filter|scale|rotate|translate|border-(?:top|right|bottom|left)-style|text-decoration.*|line-clamp|-webkit-.*|will-change|mask.*|grid|grid-template|background|font|border|border-(?:top|right|bottom|left)|outline|columns|border-spacing|--.*)$/

/** What has a utility of its own for `normal`. */
const NORMAL = /^font-(?:style|weight)$/

/** Values that no named utility stands for in every project. */
const KEYWORD = /^(?:inherit|initial|unset|revert|revert-layer)$/i

/** An address with no space and no quote in it, which would end the class it is in. */
function address(url: string): string {
  const inside = /^url\(\s*(["']?)([\s\S]*)\1\s*\)$/i.exec(url)?.[2] ?? ''
  const plainURL = inside.replaceAll(' ', '%20').replaceAll('"', '%22').replaceAll("'", '%27')
  return `url('${plainURL}')`
}

/** A value as it goes in square brackets, where a space is `_`. */
function bracketed(value: string): string {
  // Addresses keep their underscores, which Tailwind leaves alone in `url()`.
  return value
    .split(/(url\((?:"[^"]*"|'[^']*'|[^)]*)\))/i)
    .map((piece, at) => {
      if (at % 2 === 1) return address(piece)
      // A class with double quotes in it can go in no attribute as it is.
      const quoted = piece.includes("'") ? piece : piece.replaceAll('"', "'")
      return quoted.replaceAll('_', '\\_').replaceAll(/\s+/g, '_')
    })
    .join('')
}

const asWritten = (property: string, value: string) => `[${property}:${bracketed(value)}]`

const NAMED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'text-decoration-line': {
    underline: 'underline',
    overline: 'overline',
    'line-through': 'line-through',
    none: 'no-underline'
  }
}

/** A length after a prefix: `text-[14px]`, which sets no line height as `text-sm` does. */
function fontSize(value: string): string {
  return /^[.\d]+(?:px|r?em|%|v[wh])$/.test(value)
    ? `text-[${value}]`
    : asWritten('font-size', value)
}

/** What goes in a box beside an element, its characters as they are rather than by number. */
function content(value: string): string {
  if (value === 'none') return 'content-none'
  const said = value.replaceAll(/\\([\da-f]{1,6})\s?/gi, (_, code: string) =>
    String.fromCodePoint(Number.parseInt(code, 16))
  )
  const word = /^"([^"'\\]*)"$/.exec(said)
  return `content-[${bracketed(word ? `'${word[1]}'` : said)}]`
}

/** A picture, written as it is: a gradient's own utilities mix its colors in another way. */
const picture = (value: string) =>
  value === 'none'
    ? 'bg-none'
    : `bg-[${value.startsWith('var(') ? 'image:' : ''}${bracketed(value)}]`

/** Properties whose utility is written here, since it takes any value. */
const ANY: Readonly<Record<string, (value: string) => string>> = {
  'background-image': picture,
  content,
  'font-family': (value) =>
    value.startsWith('var(') ? asWritten('font-family', value) : `font-[${bracketed(value)}]`,
  'font-size': fontSize
}

/** The utilities that set one property. */
function utilities(property: string, value: string): string[] {
  const named = NAMED[property]?.[value]
  if (named) return [named]
  if (KEYWORD.test(value)) return [asWritten(property, value)]
  if (Object.hasOwn(ANY, property)) return [ANY[property](value)]
  if (AS_WRITTEN.test(property) || (value === 'normal' && !NORMAL.test(property)))
    return [asWritten(property, value)]
  const said = attributeWords(twirl(`${property}: ${value}`)).map((utility) =>
    utility
      .replace(/-\[(?:#fff(?:fff)?|white)\]$/i, '-white')
      .replace(/-\[(?:#000(?:000)?|black)\]$/i, '-black')
  )
  return said.length > 0 ? said : [asWritten(property, value)]
}

/** Sides or corners put back together, so `p-4` is not four utilities. */
interface Family {
  names: readonly string[]
  written: (four: readonly string[]) => string[]
}

const ZERO_WIDTH = /^0$/

function borderWidth(side: string, value: string): string {
  const width = plain(value)
  if (width === '1px') return `border${side}`
  if (ZERO_WIDTH.test(width)) return `border${side}-0`
  return /^\d+px$/.test(width)
    ? `border${side}-${/^[248]px$/.test(width) ? width.slice(0, 1) : `[${width}]`}`
    : `border${side}-[length:${bracketed(value)}]`
}

const same = (values: readonly string[]) => values.every((value) => value === values[0])

const perFamily: readonly Family[] = [
  {
    names: SIDES.map((side) => `border-${side}-width`),
    written: (four) =>
      same(four)
        ? [borderWidth('', four[0])]
        : four.map((value, at) => borderWidth(`-${SIDES[at][0]}`, value))
  },
  ...['margin', 'padding'].map((name) => ({
    names: SIDES.map((side) => `${name}-${side}`),
    written: (four: readonly string[]) => {
      const letter = name[0]
      const [top, right, bottom, left] = four.map((value, at) =>
        utilities(`${name}-${SIDES[at]}`, value).join(' ')
      )
      const across = right.replace(`${letter}r-`, `${letter}l-`) === left
      const down = top.replace(`${letter}t-`, `${letter}b-`) === bottom
      const of = (utility: string, axis: string) =>
        utility.replace(new RegExp(`^(-?)${letter}[trbl]-`), `$1${letter}${axis}-`)
      if (across && down && of(top, '') === of(right, '')) return [of(top, '')]
      return [
        ...(down ? [of(top, 'y')] : [top, bottom]),
        ...(across ? [of(right, 'x')] : [right, left])
      ]
    }
  })),
  ...['margin', 'padding'].flatMap((name) =>
    [
      ['left', 'right', 'x'],
      ['top', 'bottom', 'y']
    ].map(([first, second, axis]) => ({
      names: [`${name}-${first}`, `${name}-${second}`],
      written: ([one, other]: readonly string[]) => {
        const own = utilities(`${name}-${first}`, one)
        return one === other
          ? own.map((it) => it.replace(/^(-?[mp])[lt]-/, `$1${axis}-`))
          : [...own, ...utilities(`${name}-${second}`, other)]
      }
    }))
  ),
  ...['style', 'color'].map((name) => ({
    names: SIDES.map((side) => `border-${side}-${name}`),
    written: (four: readonly string[]) =>
      same(four)
        ? utilities(`border-${name}`, four[0])
        : four.flatMap((value, at) => utilities(`border-${SIDES[at]}-${name}`, value))
  })),
  {
    names: ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(
      (corner) => `border-${corner}-radius`
    ),
    written: (four) => utilities('border-radius', same(four) ? four[0] : four.join(' '))
  },
  {
    names: ['row-gap', 'column-gap'],
    written: ([row, column]) =>
      row === column
        ? utilities('gap', row)
        : [...utilities('row-gap', row), ...utilities('column-gap', column)]
  },
  {
    names: ['overflow-x', 'overflow-y'],
    written: ([x, y]) => (x === y ? [`overflow-${x}`] : [`overflow-x-${x}`, `overflow-y-${y}`])
  },
  {
    names: ['flex-grow', 'flex-shrink', 'flex-basis'],
    written: ([grow, shrink, basis]) => {
      const flex = `${grow} ${shrink} ${plain(basis)}`
      const named = { '1 1 0%': 'flex-1', '1 1 auto': 'flex-auto', '0 0 auto': 'flex-none' }[flex]
      return named ? [named] : [`flex-[${bracketed(`${grow} ${shrink} ${basis}`)}]`]
    }
  }
]

/** What one state of an element sets, as utilities; `forced` are to win over any other. */
export function declarationUtilities(
  said: readonly Said[],
  forced: ReadonlySet<string> = new Set()
): string[] {
  const values = new Map(said)
  const written = new Map<string, string[]>()
  for (const { names, written: print } of perFamily) {
    if (names.some((name) => written.has(name))) continue
    const four = names.map((name) => values.get(name))
    const marked = names.filter((name) => forced.has(name)).length
    // Sides of which only some are to win stay apart, and so do those some of which are unsaid.
    if (!four.every((value) => value !== undefined) || (marked > 0 && marked < names.length))
      continue
    if (four.some((value) => KEYWORD.test(value)) && !same(four)) continue
    written.set(
      names[0],
      print(four).map((utility) => (marked > 0 ? `${utility}!` : utility))
    )
    for (const name of names.slice(1)) written.set(name, [])
  }
  return said.flatMap(([name, value]) => {
    const done = written.get(name)
    if (done) return done
    const width = /^border-(top|right|bottom|left)-width$/.exec(name)
    const own = width ? [borderWidth(`-${width[1][0]}`, value)] : utilities(name, value)
    return own.map((utility) => (forced.has(name) ? `${utility}!` : utility))
  })
}
