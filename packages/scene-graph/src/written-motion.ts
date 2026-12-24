import type { WrittenHTML } from './written'

const STYLED_ANIMATION = /(?:^|[\s;"'{])(?:-webkit-)?animation(?:-name)?\s*:/i
const KEYFRAMES = /@(?:-webkit-)?keyframes\s|\bkalka-[a-z]+\s+[\d.]+m?s/i
const MOVING_DRAWING = /<(?:animate|animateMotion|animateTransform|set)[\s>]/i
/** A clip that starts when the page does. */
const PLAYING_CLIP = /<video\s(?:[^>]*\s)?autoplay[\s=>/]/i
const BLOCK = /\{[^{}]*\}/g
/** What selects an element under the pointer or in focus, which no page starts in. */
const ANSWERING = /:(?:hover|active|focus)/i

/**
 * The page without what its elements do when used. It looks from each block back to the selector
 * before it: a search for the selectors first starts again at every character of an embedded
 * image, and takes minutes on a megabyte.
 */
function atRest(html: string): string {
  return html.replace(BLOCK, (block, at: number) => {
    const before = Math.max(html.lastIndexOf('{', at - 1), html.lastIndexOf('}', at - 1))
    return ANSWERING.test(html.slice(before + 1, at)) ? '' : block
  })
}

/** Whether something in a page moves by itself. */
export function pageMoves({ html }: WrittenHTML): boolean {
  if (MOVING_DRAWING.test(html) || PLAYING_CLIP.test(html)) return true
  return KEYFRAMES.test(html) && STYLED_ANIMATION.test(atRest(html))
}
