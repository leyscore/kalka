import { describe, expect, test } from 'bun:test'

import {
  at,
  draw,
  ellipse,
  frame,
  line,
  rectangle,
  section,
  size,
  solid,
  words,
  type Sketch
} from '#dom-css-tests/drawing'
import { addTokens, COLOR } from '#dom-css-tests/tokens/design-system'
import { sceneNodesToTailwindJSX, sceneNodesToTailwindJSXWithLayers } from '#dom-css/index'

import { SceneGraph } from '@kalka/scene-graph'

function code(sketches: Sketch[], options = {}, graph = new SceneGraph()): string {
  const page = graph.getPages()[0].id
  const ids = sketches.map((sketch) => draw(graph, page, sketch).id)
  return sceneNodesToTailwindJSX(graph, ids, options)
}

const NAMED = { layerNames: true }
const small = size(8, 8)

describe('elements', () => {
  test('are named after their layer when asked to be, which no name breaks out of', () => {
    expect(code([rectangle('Box', small)], NAMED)).toStartWith('<div data-name="Box" className=')
    for (const [name, written] of [
      ['a" onClick={alert(1)} x="', String.raw`"a\" onClick={alert(1)} x=\""`],
      [String.raw`a\b`, String.raw`"a\\b"`],
      ['two\nlines', String.raw`"two\nlines"`]
    ])
      expect(code([rectangle(name, small)], NAMED)).toStartWith(
        `<div data-name={${written}} className=`
      )
    expect(code([rectangle('Box', small)])).not.toContain('data-name')
  })

  test('are ones of HTML, and never the shapes of Kalka', () => {
    const all = code([
      rectangle('A', size(40, 40)),
      ellipse('B', size(80, 80)),
      section('C', size(800, 600)),
      words('D', 'Hello', size(200, 24))
    ])
    // What is selected together is written apart.
    const tags = all.split('\n\n').map((element) => /^<(\w+)/.exec(element)?.[1])
    expect(tags).toEqual(['div', 'div', 'section', 'p'])
  })

  test('are inside one another as the layers are', () => {
    const title = words('Title', 'Your plan', {
      ...size(200, 20),
      fontSize: 18,
      fontWeight: 700,
      fills: [solid(0, 0, 0)]
    })
    const column = { ...size(320, 200), layoutMode: 'VERTICAL', itemSpacing: 8 } as const
    const [open, text, close] = code([frame('Card', column, title)]).split('\n')
    expect(open).toMatch(/^<div className="flex flex-col .*gap-2/)
    expect(text).toMatch(/^ {2}<p className=".*">Your plan<\/p>$/)
    for (const name of ['text-lg', 'font-bold', 'text-black']) expect(text).toContain(name)
    expect(close).toBe('</div>')
  })

  test('of a row are placed by it', () => {
    const hugs = { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' } as const
    const row = frame(
      'Row',
      { ...size(300, 80), ...hugs, layoutMode: 'HORIZONTAL', itemSpacing: 12 },
      rectangle('A', size(40, 40)),
      rectangle('B', at(52, 0, 40, 40))
    )
    const written = code([row])
    expect(written).toMatch(/^<div className="(.* )?flex /)
    expect(written).toContain('gap-3')
    expect(written).not.toContain('absolute')
  })
})

describe('the list of layers', () => {
  /** The names of the elements in the order that their tags open. */
  const namesIn = (written: string) =>
    Array.from(written.matchAll(/<[a-z]\w*\s+data-name="([^"]*)"/g), ([, name]) => name)

  test('has the layer of each element, in the order of the code', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const inside = [words('Title', 'Hello'), rectangle('Swatch', size(20, 20))]
    const card = draw(graph, page, frame('Card', size(200, 100), ...inside))
    const badge = draw(graph, page, frame('Badge', size(40, 20)))
    const ids = [card.id, badge.id]

    const { code: written, layerIds } = sceneNodesToTailwindJSXWithLayers(graph, ids, NAMED)
    expect(namesIn(written)).toEqual(['Card', 'Title', 'Swatch', 'Badge'])
    expect(layerIds.map((id) => graph.getNode(id ?? '')?.name)).toEqual(namesIn(written))
    expect(written).toBe(sceneNodesToTailwindJSX(graph, ids, NAMED))
  })

  test('has no layer that draws nothing, as it has no element', () => {
    const graph = new SceneGraph()
    const inside = [rectangle('Empty', size(0, 0)), words('Title', 'Plan')]
    const page = graph.getPages()[0].id
    const card = draw(graph, page, frame('Card', size(80, 40), ...inside))
    const { code: written, layerIds } = sceneNodesToTailwindJSXWithLayers(graph, [card.id])
    expect(written.match(/<\w/g)).toHaveLength(2)
    expect(layerIds.map((id) => graph.getNode(id ?? '')?.name)).toEqual(['Card', 'Title'])
  })
})

test('a token is a utility where Tailwind makes one from its name, and a variable elsewhere', () => {
  const graph = new SceneGraph()
  addTokens(
    graph,
    'Brand',
    { one: 'One' },
    {
      gutter: ['Gutter', [16], { scopes: ['GAP'] }],
      ink: ['Ink', [COLOR.ink], { scopes: ['FRAME_FILL'] }],
      outline: ['Outline', [COLOR.ink], { scopes: [], codeSyntax: { WEB: 'var(--brand-outline)' } }]
    }
  )
  const ink = solid(COLOR.ink.r, COLOR.ink.g, COLOR.ink.b)
  const card = frame('Card', {
    ...size(80, 40),
    layoutMode: 'HORIZONTAL',
    itemSpacing: 16,
    fills: [ink],
    strokes: [line(1, ink)],
    boundVariables: {
      itemSpacing: 'gutter',
      'fills/0/color': 'ink',
      'strokes/0/color': 'outline'
    }
  })
  const written = code([card], {}, graph)
  for (const name of ['gap-gutter', 'bg-ink', 'outline-(--brand-outline)'])
    expect(written).toContain(name)
})
