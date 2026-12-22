import type { PageElement, StateCase } from '@kalka/scene-graph'
import { type useStateMessages } from '@kalka/vue'

import { isNamed, PROPERTY_NAMES, USUAL_SCREENS } from './properties'

type Texts = ReturnType<typeof useStateMessages>['value']

export function propertyName(name: string, texts: Texts): string {
  return isNamed(name) ? texts[PROPERTY_NAMES[name]] : name
}

const STATE_NAMES = {
  hover: 'hover',
  'focus-visible': 'focus',
  focus: 'focus',
  active: 'pressed'
} as const

const isKnown = (name: string): name is keyof typeof STATE_NAMES => Object.hasOwn(STATE_NAMES, name)

/** The window an `@media` is for, as people say it. */
export function screenName({ text, min, max }: StateCase['media'][number], texts: Texts): string {
  if (min !== null && max !== null) return texts.between({ min: `${min}`, max: `${max}` })
  if (min !== null) return texts.from({ width: `${min}` })
  if (max === null) return text
  const usual = USUAL_SCREENS.find((screen) => screen.max === max)
  const upTo = texts.upTo({ width: `${max}` })
  return usual ? `${texts[usual.name]}, ${upTo.toLocaleLowerCase()}` : upTo
}

/** What a state is called: `Hover`, `Hover on card`, `Phone, up to 600 px`. */
export function stateName(
  { media, states, pseudo }: StateCase,
  { element }: PageElement,
  layerOf: (element: number) => string | undefined,
  texts: Texts
): string {
  const parts = media.map((condition) => screenName(condition, texts))
  if (pseudo) parts.push(texts[pseudo])
  for (const { name, element: of } of states) {
    const state = isKnown(name) ? texts[STATE_NAMES[name]] : `:${name}`
    const layer = of === element ? undefined : layerOf(of)
    parts.push(layer === undefined ? state : texts.onLayer({ state, layer }))
  }
  return parts.join(', ')
}
