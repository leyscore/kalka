import type { WrittenHTML } from './written'

const STYLED_ANIMATION = /(?:^|[\s;"'{])(?:-webkit-)?animation(?:-name)?\s*:/i
const KEYFRAMES = /@(?:-webkit-)?keyframes\s|\bkalka-[a-z]+\s+[\d.]+m?s/i
const MOVING_DRAWING = /<(?:animate|animateMotion|animateTransform|set)[\s>]/i
/** A clip that starts when the page does. */
const PLAYING_CLIP = /<video\s(?:[^>]*\s)?autoplay[\s=>/]/i
/** Rules for an element under the pointer or in focus, which no page starts in. */
const ANSWERING_RULES = /[^{}]*:(?:hover|active|focus)[^{}]*\{[^{}]*\}/gi

/** Whether something in a page moves by itself. */
export function pageMoves({ html }: WrittenHTML): boolean {
  if (MOVING_DRAWING.test(html) || PLAYING_CLIP.test(html)) return true
  return KEYFRAMES.test(html) && STYLED_ANIMATION.test(html.replace(ANSWERING_RULES, ''))
}
