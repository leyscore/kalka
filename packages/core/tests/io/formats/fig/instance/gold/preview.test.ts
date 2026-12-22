import { expect, setDefaultTimeout, test } from 'bun:test'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { readFixtureArrayBuffer } from '#core-tests/helpers/fig/fixtures'
import { GOLD_INPUT } from '#core-tests/helpers/fig/gold'
import { named } from '#core-tests/io/formats/fig/roundtrip/reopen'
import { compact } from 'es-toolkit/array'

import { FigmaAPI } from '@kalka/core'
import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { initCodec } from '@kalka/core/kiwi'
import { parseFigBuffer } from '@kalka/fig'
import {
  interpretInstance,
  linkInstanceSourceChildren,
  mapInstanceSourceChildren,
  materializeComponentClosure,
  materializeInstance,
  type InstanceOccurrence
} from '@kalka/fig/instance-overrides'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

setDefaultTimeout(30_000)

const BADGE = '1:935'
const ICONS_HIDDEN = ['home', 'chevron-right']

/** The layer that these names lead to, each inside the one before. */
function inside(layer: InstanceOccurrence, ...names: string[]): InstanceOccurrence {
  return names.reduce((parent, name) => {
    const child = parent.children.find(({ properties }) => properties.name === name)
    if (!child) throw new Error(`No "${name}" in "${parent.properties.name}"`)
    return child
  }, layer)
}

function readInput() {
  const { nodeChanges, blobs } = parseFigBuffer(readFixtureArrayBuffer('gold-preview.fig'))
  const unresolved: unknown[] = []
  const options = {
    derivedBounds: true,
    onUnresolvedProperty: (property: unknown) => void unresolved.push(property)
  }
  const input = interpretInstance(nodeChanges, GOLD_INPUT, options)
  const frame = inside(input, '_input', 'Input')
  const badges = inside(frame, 'Content', 'Tags').children.filter(
    ({ properties }) => properties.name === 'Badge'
  )
  const tags = badges.map((badge) => inside(badge, '_badge-and-tag'))
  return { nodeChanges, blobs, options, unresolved, input, frame, badges, tags }
}

/** The same input as layers of a document, with the components that it is made of. */
function placeInput() {
  const read = readInput()
  const { nodeChanges, blobs, options, input } = read
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const closure = materializeComponentClosure(graph, pageId, nodeChanges, input, blobs, options)
  const placed = materializeInstance(
    graph,
    pageId,
    input,
    new Map([...closure].map(([id, { materialized }]) => [id, materialized.root.id])),
    { blobs, sourceChildren: mapInstanceSourceChildren(input, closure) }
  )
  linkInstanceSourceChildren(input, placed, closure)

  const layerOf = (
    nodes: ReadonlyMap<InstanceOccurrence, SceneNode>,
    layer: InstanceOccurrence
  ) => {
    const node = nodes.get(layer)
    if (!node) throw new Error(`"${layer.properties.name}" is not in the document`)
    return node
  }
  const badge = closure.get(BADGE)
  if (!badge) throw new Error('The badge has no component')
  const label = inside(badge.occurrence, '_badge-and-tag', 'Placeholder', 'Placeholder')
  return {
    ...read,
    graph,
    placed,
    layer: (occurrence: InstanceOccurrence) => layerOf(placed.nodes, occurrence),
    badgeId: badge.materialized.root.id,
    badgeLabel: layerOf(badge.materialized.nodes, label)
  }
}

// The sizes, components and visibility here are those Figma gives for this file.
test('an input has the badges, faces and icons that it has in Figma', () => {
  const { frame, badges, tags, unresolved } = readInput()

  expect(frame.properties.size?.x).toBeCloseTo(375.7498169, 5)
  expect(frame.properties.size?.y).toBeCloseTo(39.3802605, 5)
  const { fontSize, lineHeight } = inside(frame, 'Content', 'Placeholder', 'Placeholder').properties
  expect(fontSize).toBeCloseTo(12.471817970275879, 6)
  expect(lineHeight).toEqual({ value: 17.816883087158203, units: 'PIXELS' })

  expect(badges.map(({ mainComponentId }) => mainComponentId)).toEqual([BADGE, BADGE, BADGE])
  const faces = tags.map((tag) => inside(tag, 'Avatar').mainComponentId)
  expect(faces).toEqual(['1:726', '1:1759', '1:1761'])
  for (const tag of tags) {
    const shown = ['Avatar', 'Close-Icon', ...ICONS_HIDDEN].filter(
      (name) => inside(tag, name).properties.visible
    )
    expect(shown).toEqual(['Avatar', 'Close-Icon'])
  }
  for (const side of ['Leading', 'Trailing'])
    expect(inside(frame, side, 'Avatar').properties.visible).toBe(false)
  expect(inside(frame, 'Trailing', 'chevron-down')).toBeDefined()
  expect(unresolved).toEqual([])
})

test('the label of one badge can be written over, and its component changed after', async () => {
  const { graph, input, placed, tags, layer, badgeId, badgeLabel, unresolved } = placeInput()
  const labels = tags.map((tag) => layer(inside(tag, 'Placeholder', 'Placeholder')))
  const texts = () => labels.map(({ text }) => text)
  const faces = () => tags.map((tag) => layer(inside(tag, 'Avatar')).componentId)
  const layers = () => [...placed.nodes.values()].map(({ id, childIds }) => [id, [...childIds]])
  const api = new FigmaAPI(graph)
  expect(unresolved).toEqual([])

  const asRead = structuredClone(input)
  api.wrapNode(labels[0].id).characters = 'Edited badge'
  expect(texts()).toEqual(['Edited badge', 'Badge', 'Badge'])
  expect(input).toEqual(asRead)

  // In Figma the other two labels are written over as well, with the text they had already.
  const before = { layers: layers(), faces: faces() }
  api.wrapNode(badgeLabel.id).characters = 'Updated component'
  graph.syncInstances(badgeId)
  expect(texts()).toEqual(['Edited badge', 'Badge', 'Badge'])
  expect({ layers: layers(), faces: faces() }).toEqual(before)
  for (const [id] of before.layers) expect(graph.getNode(String(id))).toBeDefined()
  for (const tag of tags)
    for (const icon of ICONS_HIDDEN) expect(layer(inside(tag, icon)).visible).toBe(false)

  await initCodec()
  graph.updateNode(placed.root.id, { name: 'Saved input' })
  const reopened = await parseFigFile(bufferOf(await exportFigFile(graph)))
  const within = (parent: SceneNode, name: string): SceneNode[] =>
    reopened
      .getChildren(parent.id)
      .flatMap((child) => [...(child.name === name ? [child] : []), ...within(child, name)])
  const saved = within(named(reopened, 'Saved input', 'INSTANCE'), '_badge-and-tag')
  const savedTexts = saved.flatMap((tag) => within(tag, 'Placeholder').map(({ text }) => text))
  expect(compact(savedTexts)).toEqual(['Edited badge', 'Badge', 'Badge'])
  for (const tag of saved)
    for (const icon of ICONS_HIDDEN)
      expect(within(tag, icon).map(({ visible }) => visible)).toEqual([false])
})
