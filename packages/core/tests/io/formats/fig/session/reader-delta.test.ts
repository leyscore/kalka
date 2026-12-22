import { expect, test } from 'bun:test'

import { draw, PagedFile } from '#core-tests/helpers/fig/file'
import { add } from '#core-tests/helpers/sketch'

import type { SceneGraph } from '@kalka/scene-graph'

import { deserializeSceneGraph, serializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import {
  applyFigPopulationDelta,
  buildFigPopulationDelta,
  installFigMutationJournal,
  type FigMutationJournal
} from '#core/kiwi/fig/population/delta'

/** The document as another thread gets it. */
const sentCopy = (graph: SceneGraph) => deserializeSceneGraph(serializeSceneGraph(graph))

/** Reads a page, and hands over the journal of what that changed. */
function journalOf(paged: PagedFile, index: number, use: (journal: FigMutationJournal) => void) {
  const journal = installFigMutationJournal(paged.graph)
  try {
    paged.load(index)
    use(journal)
  } finally {
    journal.stop()
  }
}

const idsOn = (graph: SceneGraph, pageId: string) => graph.getChildren(pageId).map(({ id }) => id)
const componentsOf = (graph: SceneGraph) =>
  [...graph.getAllNodes()].filter(({ type }) => type === 'COMPONENT')

test('a layer read after a resume does not take the id of one deleted before it', async () => {
  const paged = new PagedFile(
    await draw((graph) => {
      add(graph, 'RECTANGLE', 'Near')
      add(graph, 'RECTANGLE', 'Far', {}, graph.addPage('Annex'))
    })
  )
  const [near] = paged.load(0)
  paged.graph.deleteNode(near.id)
  const resumed = new PagedFile(
    paged.file,
    {},
    { graph: sentCopy(paged.graph), checkpoint: structuredClone(paged.session.checkpoint()) }
  )

  const [[far], [resumedFar]] = [paged.load(1), resumed.load(1)]

  expect(resumedFar.id).toBe(far.id)
  expect(far.id).not.toBe(near.id)
})

/** A chip shown on the first page and beside it on the second, and copies of what a reader sent. */
async function openChips() {
  const paged = new PagedFile(
    await draw((graph, screens) => {
      add(graph, 'TEXT', 'Title', { text: 'Hello' })
      const kit = graph.addPage('Kit')
      const chip = add(graph, 'COMPONENT', 'Chip', {}, kit)
      add(graph, 'TEXT', 'Label', { text: 'New' }, chip)
      for (const page of [screens, kit]) graph.createInstance(chip.id, page.id)
    })
  )
  const received = sentCopy(paged.graph)
  const packed = sentCopy(paged.graph)
  packed.enableNodePacking()
  const screensId = paged.pageId(0)
  journalOf(paged, 0, (journal) => {
    const delta = buildFigPopulationDelta(paged.graph, journal, [screensId])
    applyFigPopulationDelta(received, structuredClone(delta))
    const packedDelta = buildFigPopulationDelta(paged.graph, journal, [screensId], [])
    expect(packedDelta.created).toEqual([])
    applyFigPopulationDelta(packed, structuredClone(packedDelta))
  })
  return { paged, received, packed, screensId, kitId: paged.pageId(1) }
}

test('a page read elsewhere arrives whole, with the component it needs, packed or not', async () => {
  const { paged, received, packed, screensId } = await openChips()

  expect([...packed.getAllNodes()]).toEqual([...received.getAllNodes()])
  expect(packed.instanceIndex).toEqual(received.instanceIndex)
  expect(idsOn(received, screensId)).toEqual(idsOn(paged.graph, screensId))
  const layers = received.getChildren(screensId)
  expect(layers.flatMap(({ type, text }) => (type === 'TEXT' ? text : []))).toEqual(['Hello'])
  const [chip] = componentsOf(received)
  const instance = layers.find(({ type }) => type === 'INSTANCE')
  expect(instance?.componentId).toBe(chip.id)
  expect([...(received.instanceIndex.get(chip.id) ?? [])]).toEqual([instance?.id ?? ''])
})

test('a later page keeps what was edited since, whoever reads it', async () => {
  const { paged, received, screensId, kitId } = await openChips()
  const [chip] = componentsOf(received)
  received.updateNode(chip.id, { name: 'Edited' })
  const own = received.createInstance(chip.id, screensId)
  if (!own) throw new Error('No instance')

  /** The one component is still the edited one, and knows its instances. */
  const expectKept = (graph: SceneGraph, component: typeof chip) => {
    expect(componentsOf(graph)).toEqual([component])
    expect(graph.getNode(chip.id)).toBe(component)
    expect(component.name).toBe('Edited')
    expect(graph.instanceIndex.get(chip.id)?.has(own.id)).toBe(true)
  }

  const recovered = sentCopy(received)
  const [recoveredChip] = componentsOf(recovered)
  new PagedFile(
    paged.file,
    {},
    { graph: recovered, checkpoint: structuredClone(paged.session.checkpoint()) }
  ).load(1)
  expectKept(recovered, recoveredChip)
  // Its own new layers take no id that a file could hold.
  expect(add(recovered, 'RECTANGLE', 'New').id).not.toMatch(/^0:/)

  journalOf(paged, 1, (journal) => {
    const pageIds = paged.graph.getPages().map(({ id }) => id)
    applyFigPopulationDelta(
      received,
      structuredClone(buildFigPopulationDelta(paged.graph, journal, pageIds))
    )
  })
  expect(idsOn(recovered, kitId)).toEqual(idsOn(paged.graph, kitId))
  expectKept(received, chip)
  expect(received.instanceIndex.get(chip.id)?.size).toBe(3)
})
