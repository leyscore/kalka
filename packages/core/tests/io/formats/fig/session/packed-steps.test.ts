import { expect, test } from 'bun:test'

import { readFixtureArrayBuffer } from '#core-tests/helpers/fig/fixtures'

import { exportFigFile } from '@kalka/core/io'
import { initCodec } from '@kalka/core/kiwi'
import { SceneGraph } from '@kalka/scene-graph'

import { deserializeSceneGraph, serializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import { applyFigPopulationDelta } from '#core/kiwi/fig/population/delta'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

/** The main thread's graph once every page of a file is loaded, and how many layers came packed. */
function load(file: ArrayBuffer, packs: boolean, first: 'first-page' | 'first-layers') {
  const opened = openReaderSession(file.slice(), first)
  const graph = deserializeSceneGraph(structuredClone(serializeSceneGraph(opened.graph)))
  if (packs) graph.enableNodePacking()
  let packed = 0
  for (const page of opened.graph.getPages(true))
    for (;;) {
      const { delta, pageComplete } = opened.populate(page.id, undefined, true, packs)
      packed += delta.packed?.reduce((count, { ids }) => count + ids.length, 0) ?? 0
      applyFigPopulationDelta(graph, structuredClone(delta))
      if (pageComplete) break
      opened.prepareNextStep(page.id, packs)
    }
  return { graph, packed, opened }
}

function expectSame(packed: SceneGraph, plain: SceneGraph): void {
  expect([...packed.nodeIds()].toSorted()).toEqual([...plain.nodeIds()].toSorted())
  for (const [id, node] of plain.nodeEntries()) expect(packed.getNode(id)).toEqual(node)
}

/** A page of frames, some plain and some tied to a component, then a page of one text. */
async function mixedDocument(frames = 60): Promise<ArrayBuffer> {
  await initCodec()
  const graph = new SceneGraph()
  graph.interVersion = '3.19'
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, { name: 'Button' })
  graph.createNode('TEXT', component.id, { name: 'Label', text: 'Go' })
  for (let index = 0; index < frames; index++) {
    const frame = graph.createNode('FRAME', page, { name: `Frame ${index}`, x: index * 200 })
    if (index % 3 === 0) graph.createInstance(component.id, frame.id)
    for (let child = 0; child < 100; child++)
      graph.createNode('RECTANGLE', frame.id, { name: `Box ${child}`, cornerRadius: child % 5 })
  }
  graph.createNode('TEXT', graph.addPage('Second').id, {
    text: 'Second page',
    styleRuns: [{ start: 0, length: 6, style: { fontWeight: 700, fontSize: 30 } }]
  })
  return (await exportFigFile(graph)).slice().buffer
}

test('layers read packed are the ones read as objects', async () => {
  const file = await mixedDocument()
  const packed = load(file, true, 'first-layers')
  const plain = load(file, false, 'first-layers')
  expectSame(packed.graph, plain.graph)
  // The worker made no object for the layers it sent packed.
  expect(packed.packed).toBeGreaterThan(1_000)
  expect(packed.opened.graph.nodeCount).toBeLessThan(plain.opened.graph.nodeCount)
}, 30_000)

test.each([true, false])(
  'layers other workers convert are the ones read here, by steps: %p',
  async (step) => {
    const file = await mixedDocument(150)
    const opened = openReaderSession(file.slice(), 'first-layers', 2)
    const graph = deserializeSceneGraph(structuredClone(serializeSceneGraph(opened.graph)))
    graph.enableNodePacking()
    opened.convertFirstPage()
    for (const page of opened.graph.getPages(true))
      for (let whole = false; !whole;) {
        await opened.whenConverted(page.id, !step)
        const { delta, pageComplete } = opened.populate(page.id, undefined, step, true)
        applyFigPopulationDelta(graph, structuredClone(delta))
        whole = pageComplete
        if (!whole) opened.prepareNextStep(page.id, true)
      }
    opened.dispose()
    expectSame(graph, load(file, false, 'first-layers').graph)
  },
  30_000
)

for (const name of ['slots.fig', 'circle-text.fig', 'variable-override-precedence.fig'])
  test(`${name} loads the same packed`, () => {
    const file = readFixtureArrayBuffer(name)
    expectSame(load(file, true, 'first-page').graph, load(file, false, 'first-page').graph)
  })
