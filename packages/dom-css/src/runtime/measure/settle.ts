import type { DesignElement, DesignStyleDeclaration } from '#dom-css/types'

/** Turns the CSS read for an element into what a layer holds, where the two count differently. */

const SIZE_PROPERTY = /^(?:(?:min|max)-)?(width|height)$/
const PIXELS = /^(?:0|([\d.]+)px)$/
const LENGTH = /^(?:calc\(.*\)|[\d.]+(?:%|[a-z]+))$/i

/** A size in a font's characters, another one while the canvas is still loading that font. */
const OF_FONT = /\d(?:ch|ex|ic|cap|rch|rex)\b/

const SIDES = ['top', 'right', 'bottom', 'left']

/** Sizes that leave padding and borders out, as layers hold them: with both. */
export function sizeWithBorders(element: DesignElement, computed: CSSStyleDeclaration): void {
  const around = (...sides: string[]) =>
    sides
      .flatMap((side) => [`padding-${side}`, `border-${side}-width`])
      .reduce((sum, name) => sum + (Number.parseFloat(computed.getPropertyValue(name)) || 0), 0)
  const extra = { width: around('left', 'right'), height: around('top', 'bottom') }
  for (const style of [element.computedStyle, element.inlineStyle])
    for (const [property, value] of Object.entries(style ?? {})) {
      const axis = SIZE_PROPERTY.exec(property)?.[1]
      if (!style || (axis !== 'width' && axis !== 'height') || extra[axis] === 0) continue
      // The computed size itself is the browser's word; layers take theirs from the measured box.
      if (style === element.computedStyle && property === axis) continue
      const pixels = PIXELS.exec(value.trim())
      if (pixels) style[property] = `${Number.parseFloat(pixels[1] ?? '0') + extra[axis]}px`
      else if (LENGTH.test(value.trim())) style[property] = `calc(${value} + ${extra[axis]}px)`
    }
  if (element.inlineStyle) Reflect.deleteProperty(element.inlineStyle, 'box-sizing')
}

/** A `var()` with no other in its fallback, which has at most two calls inside one another. */
const VARIABLE =
  /var\(\s*(--[^\s,()]+)\s*(?:,((?:(?!var\()[^()]|\((?:(?!var\()[^()]|\([^()]*\))*\))*))?\)/g

/** Stands for a `var()` left as written, which the one around it is then read without. */
const LEFT = /<(\d+)>/g

/** A value with the variables that are set filled in. The others keep their name and fallback. */
function withVariables(value: string, valueOf: (name: string) => string): string {
  const left: string[] = []
  const fill = (written: string, name: string) =>
    valueOf(name).trim() || `<${left.push(written) - 1}>`
  let [read, filled] = [value, value.replace(VARIABLE, fill)]
  // One in the fallback of another is filled in first.
  while (filled !== read) [read, filled] = [filled, filled.replace(VARIABLE, fill)]
  // One left as written may hold another, which came before it.
  for (let index = left.length; index > 0; index--)
    read = read.replace(LEFT, (mark, at: string) => left[Number(at)] ?? mark)
  return read
}

/**
 * Fills in the page's variables in an element's own CSS. A layer copied out of its page, or drawn
 * without the page's code, has nothing around it that defines them. One the page does not define
 * stays, for the document's own variable of that name to set, as in the Fresh library.
 */
export function fillVariables(
  { inlineStyle }: Pick<DesignElement, 'inlineStyle'>,
  computed: Pick<CSSStyleDeclaration, 'getPropertyValue'>
): void {
  if (!inlineStyle) return
  for (const [property, value] of Object.entries(inlineStyle))
    inlineStyle[property] = withVariables(value, (name) => computed.getPropertyValue(name))
}

/** Sizes in a font's characters, as the page's font made them. */
export function resolveFontSizes(
  { inlineStyle }: DesignElement,
  computed: CSSStyleDeclaration
): void {
  if (!inlineStyle) return
  for (const [property, value] of Object.entries(inlineStyle))
    if (SIZE_PROPERTY.test(property) && OF_FONT.test(value))
      inlineStyle[property] = computed.getPropertyValue(property)
}

/**
 * Removes the insets nobody set: a browser computes all four sides of a placed box in pixels,
 * and one that names both of an axis reads as stretched between them.
 */
export function dropAutoInsets(style: DesignStyleDeclaration, element: Element): void {
  if (!('computedStyleMap' in element)) return
  const written = element.computedStyleMap()
  for (const side of SIDES)
    if (written.get(side)?.toString() === 'auto') Reflect.deleteProperty(style, side)
}
