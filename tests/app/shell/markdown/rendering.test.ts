import { expect, test } from 'bun:test'

import { createMarkdownHardenOptions } from '@/app/shell/markdown/config'
import { markdownRenderKey } from '@/app/shell/markdown/state'

test('a text has its own parser, and another once it is whole', () => {
  const keys = (['message', 'reasoning'] as const).flatMap((surface) =>
    (['streaming', 'static'] as const).map((mode) => markdownRenderKey({ mode, surface }))
  )
  expect(new Set(keys).size).toBe(4)
})

test.each([
  ['http://localhost:1420', 'http://localhost:1420/'],
  ['https://design.example.org/app', 'https://design.example.org/']
])('a reply in the app at %s shows only the pictures of %s', (page, origin) => {
  expect(createMarkdownHardenOptions(page).allowedImagePrefixes).toEqual([origin])
})
