import { expect, test } from 'bun:test'

import { RED, solidPaint } from '#fig-tests/helpers/records'
import { nodeChangeToProps } from '#fig/node-change/convert'
import { convertFigmaDerivedTextGlyphs } from '#fig/node-change/derived-text/glyphs'
import { encodeVectorNetworkBlob } from '#fig/node-change/vector/network'

test('text on a path is text, with the path and where it starts', () => {
  const still = { x: 0, y: 0 }
  const network = {
    vertices: [still, { x: 100, y: 0 }],
    segments: [{ start: 0, end: 1, tangentStart: still, tangentEnd: still }],
    regions: []
  }
  const normalizedSize = { x: 100, y: 100 }
  const props = nodeChangeToProps(
    {
      type: 'TEXT_PATH',
      name: 'Badge',
      textData: { characters: 'Since 1998' },
      size: normalizedSize,
      vectorData: { vectorNetworkBlob: 0, normalizedSize, styleOverrideTable: [] },
      textPathStart: { tValue: 0.25, forward: false },
      fillPaints: [solidPaint(RED)]
    },
    [encodeVectorNetworkBlob(network)]
  )

  expect(props).toMatchObject({ nodeType: 'TEXT', name: 'Badge', text: 'Since 1998' })
  expect(props.textPathData).toMatchObject({ tValue: 0.25, forward: false, normalizedSize })
  expect(props.textPathData?.network.vertices).toMatchObject(network.vertices)
})

test('each letter keeps its own turn', () => {
  const letter = { commandsBlob: 0, fontSize: 80, advance: 2 }
  const glyphs = [
    { ...letter, firstCharacter: 0, position: { x: 10, y: 20 }, rotation: -1.75 },
    { ...letter, firstCharacter: 1, position: { x: 12, y: 22 }, rotation: 0 }
  ]

  expect(convertFigmaDerivedTextGlyphs({ glyphs }, [new Uint8Array(16)], 'Hi')).toMatchObject([
    { x: 10, y: 20, fontSize: 80, rotation: -1.75 },
    { x: 12, y: 22, fontSize: 80, rotation: 0 }
  ])
})
