// Hover and press effects: a class on the layer (`kalka-hover-grow`) that pages playing the
// design, the presenter and exported pages, style with fixed rules. The canvas leaves the rules
// out, so hovering a layer while editing does not move it.

import type { SceneNode } from '@kalka/scene-graph'

export const HOVER_EFFECTS = ['none', 'grow', 'lift', 'brighten'] as const
export type HoverEffect = (typeof HOVER_EFFECTS)[number]
export const PRESS_EFFECTS = ['none', 'shrink'] as const
export type PressEffect = (typeof PRESS_EFFECTS)[number]

export interface LayerInteraction {
  hover: HoverEffect
  press: PressEffect
}

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const TRANSITION = `transition:scale 200ms ${EASE},translate 200ms ${EASE},filter 200ms ease`

/** The rule of each effect's class, by the class. */
const RULES: Record<string, string> = {
  'kalka-hover-grow': '.kalka-hover-grow:hover{scale:1.04}',
  'kalka-hover-lift': '.kalka-hover-lift:hover{translate:0 -4px}',
  'kalka-hover-brighten': '.kalka-hover-brighten:hover{filter:brightness(1.08)}',
  'kalka-press-shrink': '.kalka-press-shrink:active{scale:0.96}'
}

const CLASS_NAME = /\bkalka-(hover|press)-[a-z]+\b/g

function rulesFor(classes: readonly string[]): string {
  if (classes.length === 0) return ''
  const transition = `${classes.map((name) => `.${name}`).join(',')}{${TRANSITION}}`
  return transition + classes.map((name) => RULES[name] ?? '').join('')
}

/** The rules for the effects the CSS or HTML given uses, for a page to carry them. */
export function interactionCSS(source: string): string {
  const names = new Set([...source.matchAll(CLASS_NAME)].map((match) => match[0]))
  return rulesFor([...names].filter((name) => name in RULES).toSorted())
}

/** Every effect's rules, for a page that plays any layer, such as the presenter. */
export const ALL_INTERACTION_CSS = rulesFor(Object.keys(RULES))

/** The hover and press effects a layer's classes give it. */
export function layerInteractionOf(node: Pick<SceneNode, 'htmlClasses'>): LayerInteraction {
  const hover = HOVER_EFFECTS.find((effect) => node.htmlClasses.includes(`kalka-hover-${effect}`))
  const press = PRESS_EFFECTS.find((effect) => node.htmlClasses.includes(`kalka-press-${effect}`))
  return { hover: hover ?? 'none', press: press ?? 'none' }
}

/** The layer's classes with its effects set to these, its own classes kept in order. */
export function layerInteractionClasses(
  classes: readonly string[],
  interaction: LayerInteraction
): string[] {
  const own = classes.filter((name) => !/^kalka-(hover|press)-/.test(name))
  if (interaction.hover !== 'none') own.push(`kalka-hover-${interaction.hover}`)
  if (interaction.press !== 'none') own.push(`kalka-press-${interaction.press}`)
  return own
}
