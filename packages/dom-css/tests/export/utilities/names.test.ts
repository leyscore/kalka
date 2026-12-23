import { describe, expect, test } from 'bun:test'

import { draw, frame, line, size, solid, words } from '#dom-css-tests/drawing'
import { declarationUtilities } from '#dom-css/export/utilities/declaration'
import { styleUtilities } from '#dom-css/export/utilities/names'
import { compileTailwindCSS } from '#dom-css/import/tailwind'
import { sceneNodesToTailwindJSX } from '#dom-css/index'

import { SceneGraph } from '@kalka/scene-graph'

/** What Tailwind makes of classes, or an empty string for one it does not know. */
async function compiled(classes: readonly string[]): Promise<string> {
  const css = await compileTailwindCSS([...classes])
  return css.split('@layer utilities').at(-1)?.split('@property')[0].replaceAll(/\s+/g, ' ') ?? ''
}

/** Declarations as Tailwind should write them back. */
const LITERAL = {
  'letter-spacing': ['-4px', '-1px', '-0.5px', '1px', '4px', '16px', '1rem', '0.02em'],
  'word-spacing': ['-1px', '4px', '0.5em'],
  'outline-offset': ['-8px', '-3px', '3px', '12px', '16px'],
  'outline-width': ['3px', '12px', '16px'],
  'border-width': ['3px', '12px', '16px', '40px'],
  'border-top-width': ['12px', '16px'],
  'border-left-style': ['dashed'],
  'font-size': ['8px', '10px', '28px', '40px', '2.5rem'],
  'font-weight': ['bolder', '450'],
  'line-height': ['normal'],
  translate: ['10px 20px', '-50% -50%'],
  'border-spacing': ['12px 16px'],
  'stroke-dasharray': ['4 2'],
  'stroke-dashoffset': ['8px'],
  'stroke-linecap': ['round'],
  'stroke-linejoin': ['bevel'],
  'paint-order': ['stroke'],
  'image-rendering': ['pixelated'],
  'font-feature-settings': ["'ss01' 1"],
  'scrollbar-color': ['red blue'],
  'scrollbar-gutter': ['stable both-edges']
}
const declarations = Object.entries(LITERAL).flatMap(([property, values]) =>
  values.map((value) => [property, value] as const)
)

describe('utilities Tailwind compiles to the declaration they stand for', () => {
  test.each(declarations)('%s: %s', async (property, value) => {
    for (const classes of [
      styleUtilities({ [property]: value }),
      declarationUtilities([[property, value]])
    ])
      expect(await compiled(classes)).toContain(`${property}: ${value};`)
  })

  test.each([
    ['font-size', 'text'],
    ['font-family', 'font'],
    ['border-width', 'border'],
    ['outline-width', 'outline'],
    ['stroke-width', 'stroke']
  ])('%s from a variable is not taken for another property', async (property, prefix) => {
    const classes = styleUtilities({ [property]: 'var(--some_thing)' })
    expect(classes.join(' ')).toStartWith(`${prefix}-[`)
    expect(await compiled(classes)).toContain(`${property}: var(--some_thing);`)
  })

  test('a variable of the theme keeps the utility named after it', () => {
    expect(styleUtilities({ 'font-size': 'var(--text-title)' }, ['--text-title'])).toEqual([
      'text-title'
    ])
  })

  test('lines come apart in utilities that keep their width, style and color', async () => {
    const css = await compiled(
      styleUtilities({
        'border-top': '16px dashed red',
        'border-left': '12px solid blue',
        outline: '12px dotted lime'
      })
    )
    for (const said of [
      'border-top-width: 16px',
      'border-top-style: dashed',
      'border-top-color: red',
      'border-left-width: 12px',
      'border-left-color: blue',
      'outline-width: 12px',
      'outline-style: dotted',
      'outline-color: lime'
    ])
      expect(css).toContain(said)
  })

  test('widths that differ are said side by side', async () => {
    const css = await compiled(styleUtilities({ 'border-width': '0 12px 16px' }))
    for (const said of ['top-width: 0px', 'right-width: 12px', 'bottom-width: 16px'])
      expect(css).toContain(`border-${said}`)
    expect(css).toContain('border-left-width: 12px')
  })

  test('a drawn title and card keep their size, spacing and border', async () => {
    const title = words('Title', 'Hello', { fontSize: 40, letterSpacing: -1, ...size(200, 48) })
    const card = { ...size(320, 200), strokes: [line(16, solid(1, 0, 0))] }
    const graph = new SceneGraph()
    const { id } = draw(graph, graph.getPages()[0].id, frame('Card', card, title))
    const code = sceneNodesToTailwindJSX(graph, [id])
    const classes = [...code.matchAll(/className="([^"]*)"/g)].flatMap(([, said]) =>
      said.split(' ')
    )
    const css = await compiled(classes)
    for (const said of ['font-size: 40px', 'letter-spacing: -1px', 'width: 16px'])
      expect(css).toContain(said)
  })
})
