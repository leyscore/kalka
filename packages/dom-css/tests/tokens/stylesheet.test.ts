import { describe, expect, test } from 'bun:test'

import dedent from 'dedent'

import { compileTailwindCSS } from '@kalka/dom-css'
import { tokenStylesheet } from '@kalka/dom-css/export'
import { SceneGraph } from '@kalka/scene-graph'

import { addTokens, alias, COLOR, type Mode, type Token } from './design-system'

/** The blues of the design system, a theme that is light or dark, and lengths by screen width. */
function themed(): SceneGraph {
  const graph = new SceneGraph()
  addTokens(
    graph,
    'Primitives',
    { base: 'Base' },
    { 'blue-500': ['Blue/500', [COLOR.blue500]], 'blue-300': ['Blue/300', [COLOR.blue300]] }
  )
  addTokens(
    graph,
    'Theme',
    { light: 'Light', dark: 'Dark' },
    {
      primary: ['Primary', [alias('blue-500'), alias('blue-300')]],
      surface: ['Surface', [COLOR.white, COLOR.ink]]
    }
  )
  const wide = { css: 'clamp(1rem, 4vw, 2rem)', resolved: 32 }
  addTokens(
    graph,
    'Space',
    { comfortable: 'Comfortable', compact: ['Compact', '@media (max-width: 640px)'] },
    {
      gutter: ['Gutter', [24, 16], { unit: 'rem', scopes: ['GAP'] }],
      page: ['Page', [32, 32], { scopes: ['WIDTH_HEIGHT'], expressions: { comfortable: wide } }]
    }
  )
  return graph
}

/** A document with one theme, whose only color differs by mode. */
function surfaceIn(modes: Record<string, Mode>, ...colors: Token[1]): SceneGraph {
  const graph = new SceneGraph()
  addTokens(graph, 'Theme', modes, { surface: ['Surface', colors] })
  return graph
}

describe('as CSS', () => {
  test('the default modes are on the root, and each other one is under its condition', async () => {
    const { css, issues } = await tokenStylesheet(themed(), { format: 'css' })
    expect(issues).toEqual([])
    expect(css.trimEnd()).toBe(dedent`
      :root {
        --color-blue-500: #3B82F5;
        --color-blue-300: #94C4FC;
        --color-primary: var(--color-blue-500);
        --color-surface: #FFFFFF;
        --spacing-gutter: 1.5rem;
        --spacing-page: clamp(1rem, 4vw, 2rem);
      }

      /* Theme: Dark */
      [data-theme="dark"] {
        --color-primary: var(--color-blue-300);
        --color-surface: #121726;
      }

      /* Space: Compact */
      @media (max-width: 640px) {
        :root {
          --spacing-gutter: 1rem;
          --spacing-page: 32px;
        }
      }
    `)
    expect(css).toEndWith('}\n')
  })

  test('a collection can name the attribute that sets its mode', async () => {
    const graph = themed()
    const theme = graph.variableCollections.get('theme')
    if (theme) theme.modeAttribute = 'data-scheme'
    const { css } = await tokenStylesheet(graph, { format: 'css' })
    expect(css).toContain('[data-scheme="dark"] {')
    expect(css).not.toContain('data-theme')
  })

  // A custom property is resolved where it is declared: one that refers to another keeps its
  // first value further in, unless it is declared there again.
  test('a mode declares again every token that leads to one it changes', async () => {
    const graph = new SceneGraph()
    addTokens(
      graph,
      'Brand',
      { acme: 'Acme', globex: 'Globex' },
      { accent: ['Accent', [COLOR.blue500, COLOR.ink]] }
    )
    addTokens(
      graph,
      'Semantic',
      { one: 'One' },
      { link: ['Link', [alias('accent')]], focus: ['Focus', [alias('link')]] }
    )
    const { css } = await tokenStylesheet(graph, { format: 'css' })
    const [, globex] = css.split('[data-brand="globex"]')
    expect(globex.match(/--[\w-]+: .+;/g)).toEqual([
      '--color-accent: #121726;',
      '--color-link: var(--color-accent);',
      '--color-focus: var(--color-link);'
    ])
  })

  test('what CSS cannot say is left out and reported, and nothing escapes its declaration', async () => {
    const escaping = '} body { display: none'
    const graph = new SceneGraph()
    addTokens(
      graph,
      'Misc',
      { a: 'A', b: ['B', `.x ${escaping}`] },
      {
        flag: ['Flag', [true, false]],
        gap: ['Gap', [8, 4], { expressions: { a: { css: `1px; ${escaping}`, resolved: 8 } } }],
        label: ['Label', ['Say "hi"', 'Bye']]
      }
    )
    const { css, issues } = await tokenStylesheet(graph, { format: 'css' })
    expect(css).toBe(':root {\n  --label: "Say \\"hi\\"";\n}\n')
    expect(issues.map(({ message }) => message)).toEqual([
      'Flag is a boolean, which CSS has no value for',
      `Gap is not a valid CSS declaration: --gap: 1px; ${escaping}`,
      `Misc: B has a condition that is not a selector or a @media, @supports or @container query: .x ${escaping}`
    ])
  })
})

describe('for Tailwind', () => {
  const variantOf = (mode: string) =>
    `@custom-variant ${mode} (&:where([data-theme="${mode}"], [data-theme="${mode}"] *));`

  test('tokens make utilities, and modes make variants', async () => {
    const { css, issues } = await tokenStylesheet(themed(), { format: 'tailwind' })
    expect(issues).toEqual([])
    expect(css).toStartWith('@theme {\n  --color-blue-500: #3B82F5;')
    expect(css).toContain(variantOf('dark'))
    expect(css).toContain('@custom-variant compact (@media (max-width: 640px));')

    const classes = ['bg-primary', 'gap-gutter', 'dark:bg-surface']
    const compiled = await compileTailwindCSS(classes, { css })
    expect(compiled).toContain('background-color: var(--color-primary)')
    expect(compiled).toContain('gap: var(--spacing-gutter)')
    expect(compiled).toContain(':where([data-theme="dark"], [data-theme="dark"] *)')
  })

  test('a mode with nothing to name it by goes by its id, in letters a selector takes', async () => {
    const graph = surfaceIn({ '1:1': 'Day', '1:2': '🌙' }, COLOR.white, COLOR.ink)
    const { css, issues } = await tokenStylesheet(graph, { format: 'tailwind' })
    expect(issues).toEqual([])
    expect(css).toContain('[data-theme="mode-1-2"] {')
    expect(css).toContain(variantOf('mode-1-2'))
  })

  test('modes that would get the same name are numbered', async () => {
    const modes = { light: 'Light', dark: 'Dark', other: 'dark!' }
    const graph = surfaceIn(modes, COLOR.white, COLOR.ink, COLOR.blue500)
    const { css, issues } = await tokenStylesheet(graph, { format: 'tailwind' })
    expect(issues).toEqual([])
    for (const [mode, color] of [
      ['dark', '#121726'],
      ['dark-2', '#3B82F5']
    ]) {
      expect(css).toContain(`[data-theme="${mode}"] {\n  --color-surface: ${color};`)
      expect(css).toContain(variantOf(mode))
    }
  })
})
