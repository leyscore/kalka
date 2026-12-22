import { expect, test } from 'bun:test'

import { offlineCSS } from '@kalka/dom-css/export'

test('CSS that is shown asks nothing of other sites', () => {
  const css = `@import url("https://a.example/x.css") screen;
@font-face { font-family: A; src: url(https://a.example/a.woff2) }
@font-face { font-family: B; src: url(data:font/woff2;base64,AA) }
.a { color: red; background: url( "//a.example/a.png" ) center, url(data:image/png;base64,AA) }`
  expect(offlineCSS(css).replaceAll(/\s+/g, ' ').trim()).toBe(
    '@font-face { font-family: B; src: url(data:font/woff2;base64,AA) } ' +
      '.a { color: red; background: url("data:,") center, url(data:image/png;base64,AA) }'
  )
})

test('CSS that only names an address in words stays as it is', () => {
  const css = '.a::after { content: "https://a.example" }'
  expect(offlineCSS(css)).toBe(css)
})
