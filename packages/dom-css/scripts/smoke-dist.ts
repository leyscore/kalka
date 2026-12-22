import { deepEqual, equal, match } from 'node:assert/strict'

import type * as Source from '../src/index'

// Paths that are not written out, as the types of a build are only there once it is built.
const [main, browser] = await Promise.all(
  ['index', 'browser'].map((name): Promise<typeof Source> => import(`../dist/${name}.js`))
)

const TEXT = 'Built'

/** Converts one element without a browser, and gives the type and width of its layer. */
async function converted(classes: string, cssText: string) {
  const html = main.serializeHTML(
    await main.jsxToDesignDocument(main.jsx('p', { class: classes, children: TEXT }))
  )
  const runtime = main.createHeadlessCSSRuntime()
  const graph = await main.htmlToSceneGraph(html, { cssText, runtime })
  const [page] = graph.getPages()
  return graph.getChildren(page.id).map(({ type, width }) => ({ type, width }))
}

match(await main.compileTailwindCSS(['w-80']), /\.w-80\b/)
deepEqual(await converted('box', '.box { display: flex; width: 90px }'), [
  { type: 'FRAME', width: 90 }
])

// These need a page to run in, so that they are there is all that can be told here.
for (const entry of [main, browser]) {
  equal(typeof entry.browserHTMLToSceneGraph, 'function')
  equal(typeof entry.browserTailwindJSXToDesignDocument, 'function')
}
