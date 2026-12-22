import { expect, test } from 'bun:test'

import { tokenValidator } from '#dom-css/tokens/cssom-validator'

// Browsers, where names are typed, refuse `a;b` too, but the parser used without one takes it.
test.each([
  [true, ['color-primary', 'spacing_4', '2xl', 'text-type-title']],
  [false, ['', '--', '-x', 'a b', 'a:b', 'a,b', 'a/b', 'a(b', 'a}b', 'a{b']]
])('answers %p to whether each of %j can name a token', (isName, names) => {
  expect(names.filter((name) => tokenValidator.name(name) !== isName)).toEqual([])
})
