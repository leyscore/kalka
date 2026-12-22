/** What an element that no browser has measured is taken for: some text, or a box. */
import { pickStyle } from '@kalka/scene-graph/css-model'

import type { DesignElement, DesignNode, DesignStyleDeclaration } from '../types'

const TEXT_TAGS = /^(?:a|button|em|h[1-6]|label|p|span|strong)$/i

/** Properties that only make sense for a box, so an element that sets one is not just its text. */
const BOX_PROPERTIES = [
  ['display', 'position', 'top', 'right', 'bottom', 'left', 'align-self', 'flex-wrap'],
  ['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height'],
  ['aspect-ratio', 'object-fit', 'overflow', 'background-color', 'box-shadow', 'border-radius'],
  ['padding', 'padding-block', 'padding-inline', 'border-color', 'border-style', 'border-width'],
  ...['top', 'right', 'bottom', 'left'].map((side) => [
    `padding-${side}`,
    `border-${side}-style`,
    `border-${side}-width`
  ])
].flat()

export function textContent(node: DesignNode): string {
  return node.type === 'text' ? node.text : node.children.map(textContent).join('')
}

export function isTextLikeElement({ tagName }: DesignElement): boolean {
  return TEXT_TAGS.test(tagName)
}

export function hasBoxStyle(style: DesignStyleDeclaration): boolean {
  return BOX_PROPERTIES.some((property) => pickStyle(style, property) !== undefined)
}
