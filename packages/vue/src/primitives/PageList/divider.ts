import type { SceneNode } from '@kalka/scene-graph'

/** Names that draw a line in the page list, as in Figma: only dashes, asterisks and spaces. */
export const PAGE_DIVIDER_PATTERN = /^[-–—*\s]+$/

/** Whether a page only separates others in the list: it is named as a line and holds nothing. */
export function isPageDivider(
  { name, childIds }: Pick<SceneNode, 'name' | 'childIds'>,
  pattern = PAGE_DIVIDER_PATTERN
): boolean {
  return childIds.length === 0 && pattern.test(name)
}
