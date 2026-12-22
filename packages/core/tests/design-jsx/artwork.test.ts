import { describe, expect, test } from 'bun:test'

import { drawn } from '#core-tests/helpers/drawn'

import type { SceneNode } from '@kalka/scene-graph'

/** The vectors drawn for what is inside an SVG 100 units wide. */
async function vectors(content: string, props = ''): Promise<SceneNode[]> {
  const { graph } = await drawn(`<svg viewBox="0 0 100 100" size={100} ${props}>${content}</svg>`)
  return graph.nodesOfType('VECTOR')
}

const points = (vector: SceneNode) => vector.vectorNetwork?.vertices.map(({ x, y }) => [x, y])

describe('inline SVG', () => {
  // The paint left out of an element is black for its fill and nothing for its stroke.
  test.each([
    ['<path d="M5 5 C 40 0 60 0 95 5 Z" fill="#F00" />', [1, 0]],
    ['<ellipse cx="50" cy="50" rx="30" ry="15" fill="#F00" />', [1, 0]],
    ['<circle cx="50" cy="50" r="15" fill="#F00" />', [1, 0]],
    ['<rect x="5" y="5" width="20" height="10" rx="3" fill="#F00" />', [1, 0]],
    ['<polygon points="10,10 90,10 50,80" fill="#F00" />', [1, 0]],
    ['<line x1="5" y1="5" x2="60" y2="70" stroke="#00F" />', [1, 1]],
    ['<polyline points="5,5 50,50 95,5" fill="none" stroke="#00F" />', [0, 1]],
    ['<path d="M5 5 L95 95" fill="none" stroke="#00F" stroke-width="3" />', [0, 1]],
    ['<path d="M5 5 H95 V95 H5 Z" fill="none" stroke="#00F" />', [0, 1]],
    ['<path d="M5 95 L50 5 L95 95 Z" fill="#F00" stroke="none" />', [1, 0]]
  ])('%s is one vector', async (element, [fills, strokes]) => {
    const drawings = await vectors(element)
    expect(drawings).toHaveLength(1)
    expect([drawings[0].fills.length, drawings[0].strokes.length]).toEqual([fills, strokes])
    expect(points(drawings[0])).not.toBeEmpty()
  })

  test('each shape is a vector of its own', async () => {
    const shapes = await vectors(
      '<circle cx="9" cy="9" r="3" /><path d="M5 5 L95 5" stroke="#000" /><rect width="9" height="9" />'
    )
    expect(shapes).toHaveLength(3)
  })

  test('takes its paint from around it and moves with its groups', async () => {
    const box = '<rect x="2" y="1" width="6" height="4" />'
    const [vector] = await vectors(
      `<g transform="translate(10 50) scale(3)">${box}</g>`,
      'fill="#00F"'
    )
    expect(vector.fills).toMatchObject([{ color: { r: 0, g: 0, b: 1 } }])
    expect(points(vector)).toEqual([
      [16, 53],
      [34, 53],
      [34, 65],
      [16, 65]
    ])
  })
})

test('a layer can be the mask of the ones after it', async () => {
  const { children } = await drawn(
    '<Frame w={60} h={60}><Ellipse mask w={30} h={30} /><Rectangle w={60} h={60} /></Frame>'
  )
  expect(children.map(({ isMask, maskType }) => [isMask, maskType])).toEqual([
    [true, 'ALPHA'],
    [false, children[1].maskType]
  ])
})
