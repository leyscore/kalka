import { expect, test } from '@playwright/test'

import type * as Exporter from '@kalka/dom-css/export'
import type * as Graph from '@kalka/scene-graph'

/** What someone typed to leave their rule and hide the page. */
const ESCAPE = '} body { display: none'

test('the browser has the last word on the values and conditions of a token stylesheet', async ({
  page
}) => {
  await page.goto('/?test')
  const { css, issues } = await page.evaluate(async (escape) => {
    const [graphPath, exporterPath] = ['/@id/@kalka/scene-graph', '/@id/@kalka/dom-css/export']
    const { SceneGraph }: typeof Graph = await import(graphPath)
    const { tokenStylesheet }: typeof Exporter = await import(exporterPath)
    const graph = new SceneGraph()
    const themes = [
      { name: 'Light' },
      { name: 'Dark' },
      { name: 'Evil', condition: `.x ${escape}` }
    ]
    graph.addCollection({
      id: 'theme',
      name: 'Theme',
      modes: themes.map((theme) => ({ modeId: theme.name, ...theme })),
      defaultModeId: 'Light',
      variableIds: []
    })
    const grey = (level: number) => ({ r: level, g: level, b: level, a: 1 })
    const everywhere = <T>(value: T) => ({ Light: value, Dark: value, Evil: value })
    const token = {
      collectionId: 'theme',
      description: '',
      hiddenFromPublishing: false
    }
    graph.addVariable({
      ...token,
      id: 'surface',
      name: 'Surface',
      type: 'COLOR',
      valuesByMode: { Light: grey(1), Dark: grey(0), Evil: grey(0.5) }
    })
    graph.addVariable({
      ...token,
      id: 'gutter',
      name: 'Gutter',
      type: 'FLOAT',
      scopes: ['GAP'],
      valuesByMode: everywhere(24),
      expressions: { Light: { css: 'clamp(1rem, 4vw, 2rem)', resolved: 24 } }
    })
    graph.addVariable({
      ...token,
      id: 'gap',
      name: 'Gap',
      type: 'FLOAT',
      valuesByMode: everywhere(8),
      expressions: { Light: { css: `1px; ${escape}`, resolved: 8 } }
    })
    const written = await tokenStylesheet(graph, { format: 'css' })
    return { css: written.css, issues: written.issues.map(({ message }) => message) }
  }, ESCAPE)

  // The gap has no value of its own in the light theme, since that one was refused, so the dark
  // theme says it.
  expect(css).toBe(`:root {
  --color-surface: #FFFFFF;
  --spacing-gutter: clamp(1rem, 4vw, 2rem);
}

/* Theme: Dark */
[data-theme="dark"] {
  --color-surface: #000000;
  --spacing-gutter: 24px;
  --gap: 8px;
}
`)
  expect(issues).toEqual([
    `Gap is not a valid CSS declaration: --gap: 1px; ${ESCAPE}`,
    `Theme: Evil has a condition that is not a selector or a @media, @supports or @container query: .x ${ESCAPE}`
  ])
})
