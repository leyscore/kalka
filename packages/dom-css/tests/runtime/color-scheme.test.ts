import { expect, test } from 'bun:test'

import { colorSchemeCSS } from '@kalka/dom-css/export'

test('a style sheet is answered for the colors it is shown in', () => {
  const css =
    ':root { color-scheme: light dark } @media ( prefers-color-scheme:dark ) and (min-width: 9px) { a { color: red } } @media (prefers-color-scheme: light) { a { color: blue } }'
  expect(colorSchemeCSS(css, 'light')).toBe(
    ':root { color-scheme: light } @media (max-width: 0px) and (min-width: 9px) { a { color: red } } @media (min-width: 0px) { a { color: blue } }'
  )
  expect(colorSchemeCSS(css, 'dark')).toBe(
    ':root { color-scheme: dark } @media (min-width: 0px) and (min-width: 9px) { a { color: red } } @media (max-width: 0px) { a { color: blue } }'
  )
})

test('a page made for one of them stays in it', () => {
  const css = ':root { color-scheme: dark }'
  expect(colorSchemeCSS(css, 'light')).toBe(css)
})
