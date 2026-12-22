import { expect, test } from 'bun:test'

import { draw, frame } from '#dom-css-tests/drawing'
import { cardFields, designSystem } from '#dom-css-tests/tokens/design-system'
import { exportHTMLBundle, sceneNodeToDesignDocument } from '#dom-css/export/index'

/** A page of one card that is painted and padded with tokens. */
async function pageWith(style: 'inline' | 'tailwind'): Promise<string> {
  const graph = designSystem()
  const card = draw(graph, graph.getPages()[0].id, frame('Card', cardFields()))
  const { files, entrypoint } = await exportHTMLBundle(sceneNodeToDesignDocument(graph, card.id), {
    html: 'standalone',
    style
  })
  return String(files.find(({ path }) => path === entrypoint)?.content)
}

test('a page declares the tokens that it uses, and those that they lead to in any mode', async () => {
  const html = await pageWith('inline')
  const [byDefault = '', dark = ''] = html.split('[data-theme="dark"]')
  expect(byDefault).toContain('--color-primary: var(--color-blue-500);')
  expect(byDefault).toContain('--spacing-gutter: 24px;')
  // Nothing is dark on this page, but it can be set to dark.
  expect(byDefault).toContain('--color-blue-300: #94C4FC;')
  expect(dark).toContain('--color-primary: var(--color-blue-300);')
  expect(html).not.toContain('--count')
})

test('a page with Tailwind has the utilities of the tokens compiled in it', async () => {
  const html = await pageWith('tailwind')
  expect(html).toMatch(/class="([^"]* )?bg-primary[ "]/)
  expect(html).toMatch(/\.bg-primary\s*\{\s*background-color: var\(--color-primary\)/)
  expect(html).toContain('--color-primary: var(--color-blue-500);')
})
