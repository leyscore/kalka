import { BUTTON_RESET, INPUT_RESET } from '#dom-css/behaviours/reset'
import { allElements } from '#dom-css/behaviours/states/tree'
import type { StateElement } from '#dom-css/behaviours/states/types'
import { omit, pick } from 'es-toolkit/object'

import { es } from '@kalka/emit'

import { kindSpec, type GeneratedKind } from './kinds'
import { restyle } from './placement'
import type { LayerRoles } from './roles'
import type { Range } from './types'

/** What typed words look like, which an input has to take from the layer it stands in for. */
const TEXT_LOOK = [
  'color opacity text-decoration text-transform letter-spacing line-height',
  'font-family font-size font-style font-weight'
].flatMap((group) => group.split(' '))

const declares = (element: StateElement, property: string) => Object.hasOwn(element.base, property)

/**
 * Makes one input of the layers that show a field's text. The design may have several, reading
 * other words in other states: the one shown at rest stays. If another is shown once the field is
 * filled, that is how typed words look, and the resting look is the placeholder's.
 */
export function drawInput(
  layers: readonly StateElement[],
  roles: LayerRoles,
  range: Range | undefined
): void {
  const input = layers.find(({ base }) => base.display !== 'none') ?? layers.at(0)
  if (!input) return
  for (const layer of layers) roles.add(layer, { input: layer === input ? 'drawn' : 'replaced' })

  const whileFilled = layers.find(
    (layer) =>
      layer !== input &&
      layer.rules.some(({ conditions }) => conditions.some(({ type }) => type === 'filled'))
  )
  if (whileFilled) {
    const placeholder = pick(input.base, TEXT_LOOK)
    input.rules.push({ conditions: [], pseudo: 'placeholder', style: placeholder })
    input.base = { ...input.base, ...pick(whileFilled.base, TEXT_LOOK) }
    // There is only this one layer now, so it no longer comes and goes with the state.
    input.rules = input.rules.filter(({ style }) => !style.display)
  }
  input.base = { ...INPUT_RESET, ...omit(input.base, ['display', 'white-space']) }
  if (range) fitNumber(input, range)
}

/**
 * Words are as wide as they read, but an input has a width of its own, so a number's gets room
 * for the longest one in range. The browser's spinner goes, as the design draws its steppers.
 */
function fitNumber(input: StateElement, { min, max }: Range): void {
  input.base.appearance = 'textfield'
  input.rules.push({
    conditions: [],
    pseudo: '-webkit-inner-spin-button',
    style: { appearance: 'none', margin: '0' }
  })
  const longest = Math.max(...[min, max].map((value) => String(value).length))
  if (!declares(input, 'width')) input.base.width = `${longest + 1}ch`
}

/**
 * Prepares the design's styles for the elements that will really have them: buttons look like
 * nothing by themselves, parts are free to be moved by the value, and sizes mean what they mean
 * in a design, padding and border included.
 */
export function adaptStyles(kind: GeneratedKind, root: StateElement, roles: LayerRoles): void {
  const { buttons = [], placed = {} } = kindSpec(kind)
  for (const [element, { part = '' }] of roles.entries()) {
    if (buttons.includes(part)) element.base = { ...BUTTON_RESET, ...element.base }
    if (Object.hasOwn(placed, part)) restyle(element, (style) => omit(style, placed[part]))
  }
  // Reka and Radix make a slider a span, on which a size alone does nothing.
  if (kind === 'slider' && !declares(root, 'display')) root.base.display = 'block'
  // A block would fill what it is in, where the design has the root hug its content.
  if (!declares(root, 'width')) root.base.width = 'fit-content'
  for (const element of allElements(root)) {
    const sized = declares(element, 'width') || declares(element, 'height')
    if (sized && !declares(element, 'box-sizing'))
      element.base = { 'box-sizing': 'border-box', ...element.base }
  }
}

const WITHIN = es.parseExpression('Math.min($max, Math.max($min, $value))')
const FROM_MINIMUM = es.parseExpression('$value - $min')
const PERCENTAGE = es.parseExpression('(($offset) / $span) * 100')
const WIDTH_STYLE = es.parseExpression(`({ width: \`\${$share}%\` })`)

/** `value` kept within its range. */
export const withinRange = (value: es.SyntaxNode, { min, max }: Range): es.SyntaxNode =>
  es.fill(WITHIN, { $value: value, $min: es.number(min), $max: es.number(max) })

/**
 * The style of a progress bar's indicator, as wide as the share of the range that `value` has
 * reached. Null when the range is empty, of which nothing is a share.
 */
export function progressWidth(range: Range, value: es.SyntaxNode): es.SyntaxNode | null {
  const span = range.max - range.min
  if (span <= 0) return null
  let share = withinRange(value, range)
  // The steps that would change nothing, as for a range from 0 to 100, are not written out.
  if (range.min !== 0) share = es.fill(FROM_MINIMUM, { $value: share, $min: es.number(range.min) })
  if (span !== 100) share = es.fill(PERCENTAGE, { $offset: share, $span: es.number(span) })
  return es.fill(WIDTH_STYLE, { $share: share })
}
