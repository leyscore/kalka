import type { SceneNode } from '@kalka/scene-graph'

import { looksLikeButton } from './subject'

/** What layers are commonly called, by the ARIA role it tells. */
const ROLE_OF_NAME: ReadonlyArray<readonly [role: string, name: RegExp]> = [
  ['icon', /^icon([-_].*)?$/i],
  ['button', /^(button|iconbutton|cta|btn[-_\s].*|.*[-_\s]btn)$/i],
  ['link', /^(text[-_]?)?link$/i],
  ['textbox', /^(input|text[-_]?field)$/i],
  ['searchbox', /^search$/i],
  ['checkbox', /^checkbox$/i],
  ['switch', /^(toggle|switch)$/i],
  ['radio', /^radio$/i],
  ['combobox', /^(select|dropdown)$/i],
  ['slider', /^slider$/i],
  ['tab', /^tab$/i],
  ['tablist', /^tabs$/i],
  ['navigation', /^(nav(bar|igation)?$|breadcrumb)/i],
  ['banner', /^header$/i],
  ['contentinfo', /^footer$/i],
  ['complementary', /^sidebar$/i],
  ['dialog', /^(modal|dialog)$/i],
  ['tooltip', /^tooltip$/i],
  ['article', /^card$/i],
  ['img', /^avatar$/i],
  ['status', /^badge$/i],
  ['alert', /^(toast|alert)$/i],
  ['list', /^list$/i],
  ['menu', /^menu$/i],
  ['progressbar', /^(progress|spinner)$/i],
  ['separator', /^(divider|separator)$/i]
]

/** The smallest font size of each heading level. */
const HEADING_SIZES = [32, 24, 20, 18]

function roleFromName(name: string): string | undefined {
  // `Button/Primary` and `Button, State=Hover` are both buttons.
  const base = name.split(/[/,=]/, 1)[0].trim()
  return ROLE_OF_NAME.find(([, pattern]) => pattern.test(base) || pattern.test(name))?.[0]
}

function textRole({ fontSize }: SceneNode): string {
  const level = HEADING_SIZES.findIndex((smallest) => fontSize >= smallest) + 1
  return level > 0 ? `heading(${level})` : 'StaticText'
}

function looksLikeSeparator({ width, height }: SceneNode): boolean {
  const thickness = Math.min(width, height)
  const length = Math.max(width, height)
  return (thickness <= 2 && length > 10) || (thickness <= 4 && length > 10 * Math.max(1, thickness))
}

/** The ARIA role a layer plays, by its name first, then by what it looks like. */
export function detectRole(layer: SceneNode): string {
  const named = roleFromName(layer.name)
  if (named) return named
  if (layer.type === 'TEXT') return textRole(layer)
  if (looksLikeSeparator(layer)) return 'separator'
  return looksLikeButton(layer) ? 'button' : 'generic'
}
