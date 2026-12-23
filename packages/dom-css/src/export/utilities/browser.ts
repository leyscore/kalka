import { longhands } from './longhands'

/**
 * What a browser gives each tag that Tailwind's base styles take away, and what they leave in its
 * place. A page written without Tailwind counts on the first, so its utilities say the
 * difference.
 */

type Styles = Readonly<Record<string, string>>

const both = (block: string, inline = '0') => ({ 'margin-block': block, 'margin-inline': inline })
const heading = (size: string, margin: string) => ({
  'font-size': size,
  'font-weight': 'bold',
  ...both(margin)
})
const LIST = { ...both('1em'), 'padding-inline-start': '40px' }
/** A browser draws this family smaller by itself where the page gives text no size. */
const MONO = { 'font-family': 'monospace' }
const CONTROL = {
  'font-family': 'Arial',
  'font-size': '13.3333px',
  'font-weight': 'normal',
  'line-height': 'normal',
  'letter-spacing': 'normal',
  'box-sizing': 'border-box'
}
const FIELD = {
  ...CONTROL,
  color: 'fieldtext',
  'background-color': 'field',
  padding: '1px 2px',
  border: '2px inset light-dark(#767676, #858585)'
}
const BUTTON = {
  ...CONTROL,
  color: 'buttontext',
  'background-color': 'buttonface',
  padding: '1px 6px',
  border: '2px outset buttonborder'
}
const REPLACED = { display: 'inline', 'vertical-align': 'baseline' }
const PICTURE = { ...REPLACED, 'max-width': 'none' }
const LOWERED = { 'font-size': 'smaller', 'line-height': 'inherit', position: 'static' }
const CELL = { padding: '1px' }

const BROWSER: Readonly<Record<string, Styles>> = {
  a: { color: 'rgb(0 0 238)', 'text-decoration': 'underline' },
  audio: REPLACED,
  blockquote: both('1em', '40px'),
  button: BUTTON,
  canvas: REPLACED,
  code: MONO,
  dd: { 'margin-inline-start': '40px' },
  dialog: { margin: 'auto', padding: '1em', border: 'medium solid' },
  dl: both('1em'),
  embed: REPLACED,
  fieldset: {
    margin: '0 2px',
    padding: '0.35em 0.75em 0.625em',
    border: '2px groove threedface'
  },
  figure: both('1em', '40px'),
  h1: heading('2em', '0.67em'),
  h2: heading('1.5em', '0.83em'),
  h3: heading('1.17em', '1em'),
  h4: heading('1em', '1.33em'),
  h5: heading('0.83em', '1.67em'),
  h6: heading('0.67em', '2.33em'),
  hr: {
    margin: '0.5em auto',
    border: '1px inset',
    color: 'gray',
    height: 'auto',
    overflow: 'hidden'
  },
  iframe: { ...REPLACED, border: '2px inset' },
  img: PICTURE,
  input: FIELD,
  kbd: MONO,
  legend: { padding: '0 2px' },
  option: { padding: '0 2px 1px' },
  menu: LIST,
  object: REPLACED,
  ol: { ...LIST, 'list-style-type': 'decimal' },
  p: both('1em'),
  pre: { ...MONO, ...both('1em') },
  samp: MONO,
  select: {
    ...CONTROL,
    color: 'fieldtext',
    'background-color': 'field',
    border: '1px solid light-dark(#767676, #858585)'
  },
  small: { 'font-size': 'smaller' },
  sub: { ...LOWERED, 'vertical-align': 'sub', bottom: 'auto' },
  sup: { ...LOWERED, 'vertical-align': 'super', top: 'auto' },
  svg: REPLACED,
  table: { 'border-collapse': 'separate', 'border-color': 'currentcolor' },
  td: CELL,
  textarea: {
    ...FIELD,
    'font-family': 'monospace',
    padding: '2px',
    'border-width': '1px',
    'border-style': 'solid',
    resize: 'both'
  },
  th: CELL,
  ul: { ...LIST, 'list-style-type': 'disc' },
  video: PICTURE
}

const NO_BOX = { margin: '0', padding: '0', border: '0 solid' }

const INHERITED = Object.fromEntries(
  ['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'color'].map(
    (name) => [name, 'inherit']
  )
)
const BASE_CONTROL = {
  ...INHERITED,
  'background-color': 'transparent',
  'border-radius': '0',
  opacity: '1'
}
const BASE_REPLACED = { display: 'block', 'vertical-align': 'middle' }
const BASE_PICTURE = { ...BASE_REPLACED, 'max-width': '100%', height: 'auto' }
const BASE_HEADING = { 'font-size': 'inherit', 'font-weight': 'inherit' }
const BASE_SMALL = { 'font-size': '75%', 'line-height': '0', position: 'relative' }

const TAILWIND: Readonly<Record<string, Styles>> = {
  a: { color: 'inherit', 'text-decoration': 'inherit' },
  audio: BASE_REPLACED,
  button: BASE_CONTROL,
  canvas: BASE_REPLACED,
  code: { 'font-size': '1em' },
  embed: BASE_REPLACED,
  ...Object.fromEntries(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((tag) => [tag, BASE_HEADING])),
  hr: { color: 'inherit', height: '0', 'border-top-width': '1px' },
  iframe: BASE_REPLACED,
  img: BASE_PICTURE,
  input: BASE_CONTROL,
  kbd: { 'font-size': '1em' },
  menu: { 'list-style-type': 'none' },
  object: BASE_REPLACED,
  ol: { 'list-style-type': 'none' },
  pre: { 'font-size': '1em' },
  samp: { 'font-size': '1em' },
  select: BASE_CONTROL,
  small: { 'font-size': '80%' },
  sub: { ...BASE_SMALL, 'vertical-align': 'baseline', bottom: '-0.25em' },
  sup: { ...BASE_SMALL, 'vertical-align': 'baseline', top: '-0.5em' },
  svg: BASE_REPLACED,
  table: { 'border-collapse': 'collapse', 'border-color': 'inherit' },
  textarea: { ...BASE_CONTROL, resize: 'vertical' },
  ul: { 'list-style-type': 'none' },
  video: BASE_PICTURE
}

/** Values of one spelling each, to tell whether two are the same. */
export const plain = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replaceAll(/\s*,\s*/g, ',')
    .replace(/^(-?)0(?:px|em|rem)$/, '0')

const told = (styles: Styles, isTurned = false): Map<string, string> =>
  new Map(Object.entries(styles).flatMap(([name, value]) => longhands(name, value, isTurned)))

const NO_STYLES: Styles = {}
const forTag = (table: Readonly<Record<string, Styles>>, tag: string): Styles =>
  Object.hasOwn(table, tag) ? table[tag] : NO_STYLES

/** What Tailwind's base styles set on an element, which no utility has to repeat. */
export const baseStyles = (tag: string): ReadonlyMap<string, string> =>
  new Map([...told(NO_BOX), ...told(forTag(TAILWIND, tag))])

const CHECKS = new Set(['checkbox', 'radio'])
const PRESSED = new Set(['button', 'submit', 'reset'])
const LIST_TAGS = new Set(['ul', 'ol', 'menu'])
const BULLETS = ['disc', 'circle', 'square']

function inputStyles(type: string): Styles {
  if (CHECKS.has(type))
    return { margin: type === 'radio' ? '3px 3px 0 5px' : '3px 3px 3px 4px', border: '0 solid' }
  if (PRESSED.has(type)) return BUTTON
  if (type === 'range') return { margin: '2px', color: '#9d968e' }
  if (type === 'color') return { ...BUTTON, padding: '1px 2px', 'border-width': '1px' }
  if (type === 'file' || type === 'image') return CONTROL
  return FIELD
}

const POPOVER = { margin: 'auto', padding: '0.25em', border: 'medium solid' }

/** The parts of a control the browser draws as the system does until a page styles one of them. */
const NATIVE = /^(?:border|background)(?:-|$)/
const CONTROLS = new Set(['button', 'input', 'select', 'textarea'])
const DRAWN = ['border', 'background-color', 'border-radius']

function withNativeLook(styles: Map<string, string>): Map<string, string> {
  for (const name of styles.keys()) if (NATIVE.test(name)) styles.delete(name)
  for (const name of DRAWN) styles.set(name, 'revert')
  return styles
}

export interface BrowserElement {
  tag: string
  attributes: Readonly<Record<string, string>>
  /** The tags of the elements it is in. */
  around: readonly string[]
  /** Every property the page sets on it. */
  styled: ReadonlySet<string>
  /** Whether text can run another way than from left to right and down. */
  isTurned: boolean
}

/** What an element of a page starts from, before any of the page's own styles. */
export function browserStyles({
  tag,
  attributes,
  around,
  styled,
  isTurned
}: BrowserElement): Map<string, string> {
  const own =
    tag === 'input'
      ? inputStyles('type' in attributes ? attributes.type.toLowerCase() : 'text')
      : forTag(BROWSER, tag === 'a' && !('href' in attributes) ? '' : tag)
  const styles = new Map([...baseStyles(tag), ...told(own, isTurned)])
  if ('popover' in attributes) for (const said of told(POPOVER)) styles.set(...said)
  const lists = around.filter((name) => LIST_TAGS.has(name)).length
  if (LIST_TAGS.has(tag) && lists > 0) {
    // A list in a list has no margin of its own, and bullets of another shape.
    for (const [side] of told({ 'margin-block': '0' }, isTurned)) styles.set(side, '0')
    if (tag !== 'ol') styles.set('list-style-type', BULLETS[Math.min(lists, 2)])
  }
  const { height = '' } = attributes
  if ((tag === 'img' || tag === 'video') && /^\d+(?:\.\d+)?%?$/.test(height))
    styles.set('height', height.endsWith('%') ? height : `${height}px`)
  if (CONTROLS.has(tag) && ![...styled].some((name) => NATIVE.test(name)))
    return withNativeLook(styles)
  return styles
}
