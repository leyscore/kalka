import { describe, expect, test } from 'bun:test'

// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { toJsonSchema as toJSONSchema } from '@valibot/to-json-schema'
import * as v from 'valibot'

import { getTool, type ToolResult } from '#tests/helpers/tools'
import { Workbench } from '#tests/helpers/workbench'

describe('create_shape', () => {
  test('answers with the layer that it put where it was asked to', () => {
    const bench = new Workbench()
    const box = { x: 100, y: 200, width: 300, height: 400 }
    const { id, ...answer } = bench.run<{ id: string }>('create_shape', {
      type: 'FRAME',
      name: 'Poster',
      ...box
    })
    expect(answer).toMatchObject({ name: 'Poster', type: 'FRAME' })
    expect(bench.stored(id)).toMatchObject(box)
  })

  test('puts a layer in the parent it is given', () => {
    const bench = new Workbench()
    const parent = bench.draw('FRAME')
    const child = bench.draw('RECTANGLE', { parent_id: parent })
    expect(bench.layer(parent).children.map(({ id }) => id)).toEqual([child])
  })

  test('describes every type that it accepts', () => {
    const { input, description } = getTool('create_shape')
    const { type } = toJSONSchema(input, { typeMode: 'input' }).properties ?? {}
    const accepted = v.parse(v.object({ enum: v.array(v.string()) }), type).enum

    expect(accepted).not.toBeEmpty()
    for (const name of accepted) expect(description).toContain(name)
  })
})

test('combine_as_variants leaves components with different parents where they are', () => {
  const bench = new Workbench()
  const parents = [bench.add('FRAME'), bench.add('FRAME')]
  const ids = parents.map((parent) => bench.add('COMPONENT', {}, parent))

  const { error } = bench.run('combine_as_variants', { ids })
  expect(error).toBe('combineAsVariants requires components to share a parent')
  expect(ids.map((id) => bench.stored(id).parentId)).toEqual(parents)
})

describe('render', () => {
  const render = (jsx: string, bench = new Workbench()) =>
    bench.run<Promise<ToolResult & { children: string[] }>>('render', { jsx })

  test('answers with the root it drew and its children', async () => {
    const card = await render(
      '<Frame name="Card" w={200} h={100} bg="#FFF"><Text>Hello</Text></Frame>'
    )
    expect(card).toMatchObject({ name: 'Card', type: 'FRAME' })
    expect(card.children).toHaveLength(1)
  })

  test.each([
    ['frame', '<Frame name="Card" w={200} h={100} mt={8} />'],
    ['svg', '<svg viewBox="0 0 1 1" mt={8}><path d="M0 0 L1 1" /></svg>']
  ])('warns of a prop that a %s does not take', async (tag, jsx) => {
    const { warnings } = await render(jsx)
    expect(warnings).toEqual([`Unsupported prop "mt" on <${tag}> is ignored.`])
  })

  test('has nothing to say about the attributes of SVG', async () => {
    const line = 'stroke="#021A3B" stroke-width="6" fill="none"'
    const { warnings } = await render(
      `<svg name="Boat" viewBox="0 0 640 700" size={600}><path d="M380 40 L380 560" ${line} /></svg>`
    )
    expect(warnings).toBeUndefined()
  })

  test('draws text whose style get_node can read back', async () => {
    const bench = new Workbench()
    const style = 'size={24} weight={700} font="Inter" color="#111" textAlign="center"'
    const card = await render(
      `<Frame name="Card" w={200} h={100}><Text name="Title" ${style}>Hello</Text></Frame>`,
      bench
    )
    expect(bench.run('get_node', { id: card.children[0], depth: 0 })).toMatchObject({
      characters: 'Hello',
      fontFamily: 'Inter',
      fontSize: 24,
      fontWeight: 700,
      textAlignHorizontal: 'CENTER'
    })
  })
})

describe('create_vector', () => {
  const NO_TANGENT = { x: 0, y: 0 }
  const straight = (start: number, end: number) => ({
    start,
    end,
    tangentStart: NO_TANGENT,
    tangentEnd: NO_TANGENT
  })

  function draw(path: string, place = { x: 0, y: 0 }) {
    const bench = new Workbench()
    return bench.stored(bench.run<{ id: string }>('create_vector', { ...place, path }).id)
  }

  test('fits its box to a curve given as SVG path data', () => {
    const place = { x: 100, y: 200 }
    const vector = draw('M10 20 C20 20 30 40 40 40 L10 40 Z', place)

    expect(vector).toMatchObject({ ...place, width: 30, height: 20 })
    expect(vector.vectorNetwork).toMatchObject({
      vertices: [
        { x: 0, y: 0 },
        { x: 30, y: 20 },
        { x: 0, y: 20 }
      ],
      regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }]
    })
    expect(vector.vectorNetwork?.segments[0]).toMatchObject({
      tangentStart: { x: 10, y: 0 },
      tangentEnd: { x: -10, y: 0 }
    })
  })

  test('keeps a network given as JSON, with the tangents it left out', () => {
    const curved = { start: 0, end: 1, tangentStart: { x: 1, y: 0 }, tangentEnd: { x: -1, y: 0 } }
    const vertices = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 10 }
    ]
    const regions = [{ windingRule: 'EVENODD' as const, loops: [[0, 1, 2]] }]
    const sides = [
      { start: 1, end: 2 },
      { start: 2, end: 0 }
    ]
    const given = JSON.stringify({ vertices, segments: [curved, ...sides], regions })

    expect(draw(given).vectorNetwork).toEqual({
      vertices,
      segments: [curved, straight(1, 2), straight(2, 0)],
      regions
    })
  })

  test.each(['', 'not a path', 'null', 'M0 0 L'])('draws nothing for the path "%s"', (path) => {
    const bench = new Workbench()
    const before = bench.graph.nodeCount
    expect(bench.run('create_vector', { x: 0, y: 0, name: 'Ghost', path }).error).toBeDefined()
    expect(bench.graph.nodeCount).toBe(before)
  })
})
