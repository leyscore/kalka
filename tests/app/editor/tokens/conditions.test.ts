import { describe, expect, test } from 'bun:test'

import {
  changeConditionKind,
  CONDITION_KINDS,
  isAutomaticCondition,
  modeConditionCSS,
  parseModeCondition,
  type ModeCondition
} from '@/app/editor/tokens/conditions'

/** Each kind of condition, what is saved of it, and whether the browser switches it by itself. */
const SAVED: [ModeCondition, css: string | undefined, automatic: boolean][] = [
  [{ kind: 'manual' }, undefined, false],
  [{ kind: 'dark' }, '@media (prefers-color-scheme: dark)', true],
  [{ kind: 'light' }, '@media (prefers-color-scheme: light)', true],
  [{ kind: 'contrast' }, '@media (prefers-contrast: more)', true],
  [{ kind: 'reduced-motion' }, '@media (prefers-reduced-motion: reduce)', true],
  [{ kind: 'screen-narrower', width: 600 }, '@media (max-width: 600px)', true],
  [{ kind: 'screen-wider', width: 1200 }, '@media (min-width: 1200px)', true],
  [{ kind: 'container-narrower', width: 480 }, '@container (max-width: 480px)', true],
  [{ kind: 'container-wider', width: 37.5 }, '@container (min-width: 37.5px)', true],
  [{ kind: 'custom', css: '.night' }, '.night', false],
  [
    { kind: 'custom', css: '@supports (color: oklch(0 0 0))' },
    '@supports (color: oklch(0 0 0))',
    true
  ]
]

test('there is a row here for each kind', () => {
  expect(new Set(SAVED.map(([{ kind }]) => kind))).toEqual(new Set(CONDITION_KINDS))
})

test.each(SAVED)('%o is saved as %p, and read back', (condition, css, automatic) => {
  expect(modeConditionCSS(condition)).toBe(css)
  expect(parseModeCondition(css)).toEqual(condition)
  expect(isAutomaticCondition(condition)).toBe(automatic)
})

describe('CSS written by hand', () => {
  test.each([
    ['@media(prefers-color-scheme:dark)', { kind: 'dark' }],
    [' @media  ( min-width :  900px ) ', { kind: 'screen-wider', width: 900 }],
    ['   ', { kind: 'manual' }]
  ])('%p is the condition it says, however it is spaced', (css, condition) => {
    expect(parseModeCondition(css)).toEqual(condition as ModeCondition)
  })

  test.each([
    '@media (max-width: 40rem)',
    '@media (min-width: 1px) and (max-width: 9px)',
    '[data-theme="night"]',
    // CSS takes no such space, so a browser would not read this as dark.
    '@media\u00A0(prefers-color-scheme: dark)'
  ])('%p is kept as it is', (css) => {
    expect(parseModeCondition(css)).toEqual({ kind: 'custom', css })
  })

  test('that is empty leaves the mode to be switched by hand', () => {
    expect(modeConditionCSS({ kind: 'custom', css: ' \n' })).toBeUndefined()
  })
})

test('another kind keeps the width, or the CSS, where it has one', () => {
  const narrow: ModeCondition = { kind: 'screen-narrower', width: 720 }
  const changed = CONDITION_KINDS.map((kind) => changeConditionKind(narrow, kind))
  expect(changed.flatMap((condition) => ('width' in condition ? condition.width : []))).toEqual(
    Array.from({ length: 4 }, () => 720)
  )
  expect(changed.at(-1)).toEqual({ kind: 'custom', css: '@media (max-width: 720px)' })
  const first = changeConditionKind({ kind: 'dark' }, 'screen-wider')
  expect(first).toEqual({ kind: 'screen-wider', width: 640 })
})
