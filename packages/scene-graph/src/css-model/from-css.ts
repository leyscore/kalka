import { parseCSSColor } from '../css'
import type { Fill } from '../types'
import { paintColor } from './paint-from-css'
import type { CSSDeclarations } from './types'

/** A color as the only fill of a layer, or no fill for a color that can't be read. */
export function colorToFillFromCSS(value: string | undefined): Fill[] {
  const color = parseCSSColor(value)
  return color ? [{ type: 'SOLID', ...paintColor(color), visible: true }] : []
}

export function pickStyle(elementStyle: CSSDeclarations | undefined, property: string) {
  return elementStyle?.[property]
}

export function mergedStyle(node: {
  inlineStyle?: CSSDeclarations
  computedStyle?: CSSDeclarations
}) {
  return { ...node.inlineStyle, ...node.computedStyle }
}

/** Whether a background is clipped to the text, which then paints the letters, not the box. */
export function clipsBackgroundToText(style: CSSDeclarations): boolean {
  return [pickStyle(style, 'background-clip'), pickStyle(style, '-webkit-background-clip')].some(
    (value) => value?.trim() === 'text'
  )
}

const PICTURE = /\b(?:url|image|image-set|cross-fade|element|[a-z-]*gradient)\(/i

/** Whether a box draws a picture or a gradient behind what it holds, in CSS that is not a fill. */
export function paintsBackgroundPicture(style: CSSDeclarations): boolean {
  const drawsPicture = [pickStyle(style, 'background-image'), pickStyle(style, 'background')].some(
    (value) => value !== undefined && PICTURE.test(value)
  )
  return drawsPicture && !clipsBackgroundToText(style)
}
