import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { FontVariation } from '@kalka/scene-graph'

/** An axis tag's four letters, such as `wght`, are the four bytes of the number records hold. */
const LETTER_SHIFTS = [24, 16, 8, 0]

export function figmaAxisTagToString(axisTag: number): string {
  return String.fromCharCode(...LETTER_SHIFTS.map((shift) => (axisTag >>> shift) & 0xff))
}

export function stringToFigmaAxisTag(axis: string): number | undefined {
  if (axis.length !== LETTER_SHIFTS.length) return undefined
  const letters = LETTER_SHIFTS.map((shift, index) => axis.charCodeAt(index) << shift)
  return letters.reduce((tag, letter) => tag | letter) >>> 0
}

/** The axes a record sets, by tag or else by name; one with neither or without a value is none. */
export function convertFontVariations(nc: NodeChange): FontVariation[] {
  return (nc.fontVariations ?? []).flatMap(({ axisTag, axisName, value }) => {
    const axis = typeof axisTag === 'number' ? figmaAxisTagToString(axisTag) : axisName
    return axis && typeof value === 'number' ? [{ axis, value }] : []
  })
}
