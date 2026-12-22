import { expect, test } from 'bun:test'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { NestedLayoutScaleFixture, readFixture } from '#core-tests/helpers/fig/fixtures'
import { openWhole } from '#core-tests/helpers/fig/gold'

import { createEditor } from '@kalka/core/editor'
import { exportFigFile } from '@kalka/core/io'
import { computeAllLayouts } from '@kalka/core/layout'
import { materializeDocument, parseFigBuffer } from '@kalka/fig'
import { symbolOverridesOf } from '@kalka/fig/instance-overrides'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { hasInstanceOverride, type SceneGraph } from '@kalka/scene-graph'

import { named } from '../roundtrip/reopen'

// Records of a document in Figma: an instance scaled as a whole, with another in it. Its copy
// "edited" has the padding of both changed.
const fixture = readFixture('nested-layout-scale.json', NestedLayoutScaleFixture)

function layersOf(graph: SceneGraph) {
  const outer = named(graph, 'Scaled outer', 'INSTANCE')
  const [nested] = graph.getChildren(outer.id)
  return { outer, nested, square: graph.getChildren(nested.id)[0] }
}

function openRecords(state: 'before' | 'edited') {
  const records = [{ guid: { sessionID: 0, localID: 0 }, type: 'DOCUMENT' }, ...fixture[state]]
  const blobs = fixture.blobs.map((blob) => Uint8Array.fromBase64(blob))
  const options = { derivedBounds: true }
  const { graph, sources } = materializeDocument(records as NodeChange[], blobs, options)
  const layers = layersOf(graph)
  expect(sources.get(fixture.ids.instance)).toBe(layers.outer.id)
  return { graph, ...layers }
}

test.each([
  ['before', { padding: 10, width: 30 }, { padding: 2.5, width: 10 }],
  ['edited', { padding: 13, width: 37.5 }, { padding: 7, width: 14.5 }]
] as const)('instances in a scaled one are scaled once, %s', (state, whole, inner) => {
  const { graph, outer, nested, square } = openRecords(state)
  expect(outer.paddingLeft).toBe(whole.padding)
  expect(nested).toMatchObject({ paddingLeft: inner.padding, itemSpacing: 1.5 })
  expect(square.width).toBe(5)

  computeAllLayouts(graph)
  expect(outer.width).toBe(whole.width)
  expect(nested.width).toBe(inner.width)
  expect(square).toMatchObject({ x: inner.padding, width: 5 })
})

test('padding changed in a scaled instance is saved at the size its component has', async () => {
  const { graph, nested } = openRecords('before')
  const editor = createEditor({ graph })
  const padding = () => ({
    value: nested.paddingLeft,
    own: hasInstanceOverride(graph, nested.id, 'paddingLeft')
  })
  const [inherited, changed] = [
    { value: 2.5, own: false },
    { value: 7, own: true }
  ]
  expect(padding()).toEqual(inherited)
  editor.updateNodeWithUndo(nested.id, { paddingLeft: 7 })
  expect(padding()).toEqual(changed)
  editor.undo.undo()
  expect(padding()).toEqual(inherited)
  editor.undo.redo()
  expect(padding()).toEqual(changed)

  const file = bufferOf(await exportFigFile(graph))
  const outer = parseFigBuffer(file).nodeChanges.find(
    ({ type, name }) => type === 'INSTANCE' && name === 'Scaled outer'
  )
  // The instance is half as large.
  const saved = (outer ? symbolOverridesOf(outer) : []).map(
    (change) => change.stackHorizontalPadding
  )
  expect(saved).toContain(14)
  expect(layersOf(openWhole(file).graph).nested.paddingLeft).toBe(7)
})
