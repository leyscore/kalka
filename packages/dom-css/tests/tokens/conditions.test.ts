import { expect, test } from 'bun:test'

import { featureConditionCSS, parseFeatureCondition } from '#dom-css/tokens/conditions'

const px = (value: number) => ({ type: 'dimension', value, unit: 'px' }) as const
const keyword = (name: string) => ({ type: 'keyword', name }) as const

type Condition = NonNullable<ReturnType<typeof parseFeatureCondition>>
const onPhones: Condition = { rule: 'media', feature: 'max-width', value: px(640) }

test.each<[css: string, condition: Condition | undefined]>([
  ['@media (max-width: 640px)', onPhones],
  // CSS does not mind the spaces, comments or capitals.
  ['@media(max-width:640px)', onPhones],
  ['  @media ( max-width :  640px )  ', onPhones],
  ['@media /* phones */ (max-width: 640px)', onPhones],
  ['@MEDIA (Max-Width: 640PX)', onPhones],
  [
    '@media (prefers-color-scheme: dark)',
    { rule: 'media', feature: 'prefers-color-scheme', value: keyword('dark') }
  ],
  ['@container (min-width: 37.5px)', { rule: 'container', feature: 'min-width', value: px(37.5) }],
  // More than one feature, or something else than a feature.
  ['@media (max-width: 640px) and (orientation: landscape)', undefined],
  ['@media screen and (max-width: 640px)', undefined],
  ['@container card (min-width: 400px)', undefined],
  ['@supports (display: grid)', undefined],
  ['@media (max-width: 640px) {} .a', undefined],
  ['[data-theme="dark"]', undefined],
  // A no-break space is no space in CSS: it is a letter of the word that it touches.
  ['@media\u00A0(max-width: 640px)', undefined],
  [
    '@media (max-width:\u00A0640px)',
    { rule: 'media', feature: 'max-width', value: keyword('\u00A0640px') }
  ]
])('%j asks for %j', (css, condition) => {
  expect(parseFeatureCondition(css)).toEqual(condition)
})

test('a condition is written one way', () => {
  expect(featureConditionCSS(onPhones)).toBe('@media (max-width: 640px)')
})
