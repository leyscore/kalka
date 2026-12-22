import { expect, test } from 'bun:test'

import { nodeChangeToProps, ExportSession, writeLayer } from '#fig/node-change/index'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

function recordOf(props: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const node = graph.createNode('TEXT', graph.getPages()[0].id, { text: 'Axis', ...props })
  return writeLayer(
    new ExportSession(graph, [], { value: 2 }),
    node,
    { sessionID: 1, localID: 1 },
    0
  )[0]
}

// Figma's plugins call a mask by its shape VECTOR; its files call it OUTLINE.
test.each([
  ['ALPHA', 'ALPHA'],
  ['VECTOR', 'OUTLINE'],
  ['LUMINANCE', 'LUMINANCE']
] as const)('a mask by %s is written as %s and read back', (maskType, written) => {
  const record = recordOf({ isMask: true, maskType })

  expect(record).toMatchObject({ mask: true, maskType: written })
  expect(nodeChangeToProps(record, [])).toMatchObject({ isMask: true, maskType })
})

test('an underline keeps its distance and whether it skips letters', () => {
  const underline = {
    textDecoration: 'UNDERLINE',
    textUnderlineOffset: 5,
    textDecorationSkipInk: false
  } as const
  const record = recordOf(underline)

  expect(record).toMatchObject({
    textUnderlineOffset: { value: 5, units: 'PIXELS' },
    textDecorationSkipInk: false
  })
  expect(nodeChangeToProps(record, [])).toMatchObject(underline)
})
