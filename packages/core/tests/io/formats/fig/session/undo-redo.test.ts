import { expect, test } from 'bun:test'

import { draw, PagedFile } from '#core-tests/helpers/fig/file'
import { add } from '#core-tests/helpers/sketch'

import { createEditor } from '@kalka/core/editor'
import { recordInstanceOverride, type SceneNode } from '@kalka/scene-graph'

const instancesIn = (layers: SceneNode[]) => layers.filter(({ type }) => type === 'INSTANCE')

/** A shape on each of two pages. */
const shapeOnEachPage = () =>
  draw((graph) => {
    add(graph, 'RECTANGLE', 'Near')
    add(graph, 'RECTANGLE', 'Far', {}, graph.addPage('Annex'))
  })

test('a deleted layer stays out as more pages are read, until undone', async () => {
  const paged = new PagedFile(await shapeOnEachPage())
  const [near] = paged.load(0)
  const { graph } = paged
  const editor = createEditor({ graph })
  const checkpoint = paged.session.checkpoint()
  editor.select([near.id])
  editor.deleteSelected()
  expect(graph.hasNode(near.id)).toBe(false)

  paged.resume(checkpoint).load(1)

  expect(graph.hasNode(near.id)).toBe(false)
  editor.undo.undo()
  expect(graph.getNode(near.id)?.name).toBe('Near')
  editor.undo.redo()
  expect(graph.hasNode(near.id)).toBe(false)
})

test('a layer moved to a page not read yet is there once, and is the same, after it is', async () => {
  const paged = new PagedFile(await shapeOnEachPage())
  const [near] = paged.load(0)
  paged.graph.reparentNode(near.id, paged.pageId(1))

  const layers = paged.load(1)

  expect(paged.graph.getNode(near.id)).toBe(near)
  expect(near.parentId).toBe(paged.pageId(1))
  expect(layers.filter((layer) => layer === near)).toHaveLength(1)
})

test('instances read later show the edits made to their component since', async () => {
  const paged = new PagedFile(
    await draw((graph, kit) => {
      const chip = add(graph, 'COMPONENT', 'Chip')
      add(graph, 'TEXT', 'Label', { text: 'New' }, chip)
      const screens = graph.addPage('Screens')
      for (const page of [kit, screens]) graph.createInstance(chip.id, page.id)
      const sale = graph.createInstance(chip.id, screens.id)
      const [label] = graph.getChildren(sale?.id ?? '')
      graph.updateNode(label.id, { text: 'Sale' })
      recordInstanceOverride(graph, label.id, ['text'])
    })
  )
  const { graph } = paged
  paged.load(0)
  const [chip] = paged.all('COMPONENT')
  graph.updateNode(chip.id, { opacity: 0.4 })
  graph.updateNode(chip.childIds[0], { text: 'Fresh' })
  graph.syncInstances(chip.id)
  const checkpoint = paged.session.checkpoint()

  const read = instancesIn(paged.load(1))

  expect(read[0].opacity).toBe(0.4)
  expect(read.map(({ id }) => graph.getChildren(id)[0].text)).toEqual(['Fresh', 'Sale'])

  // Read once more from before that page, now that the component has one more layer.
  const count = graph.nodeCount
  add(graph, 'RECTANGLE', 'Dot', {}, chip)
  const again = paged.resume(checkpoint)
  const [first] = instancesIn(again.load(1))
  expect(graph.nodeCount).toBeGreaterThan(count)
  for (const { id } of [chip, first])
    expect(graph.getChildren(id).map(({ name }) => name)).toContain('Dot')
})

test.each([['the same session'], ['a resumed one']])(
  'steps of the history still apply after a page is read by %s',
  async (reader) => {
    const shown = '10:1'
    let paged = new PagedFile(
      await draw((graph, screens) => {
        const kit = graph.addPage('Kit')
        const chip = add(
          graph,
          'COMPONENT',
          'Chip',
          {
            componentPropertyDefinitions: [
              { id: shown, name: 'Dot', type: 'BOOLEAN', defaultValue: 'true' }
            ]
          },
          kit
        )
        const reference = { propertyId: shown, field: 'VISIBLE' as const }
        add(graph, 'RECTANGLE', 'Dot', { componentPropertyReferences: [reference] }, chip)
        for (const page of [screens, kit]) graph.createInstance(chip.id, page.id)
      })
    )
    const { graph } = paged
    const [instance] = instancesIn(paged.load(0))
    const [dot] = graph.getChildren(instance.id)
    const editor = createEditor({ graph })
    const seen = [dot.visible]
    const step = (take: () => void) => {
      take()
      seen.push(dot.visible)
    }
    step(() => editor.setInstanceComponentProperty(instance.id, shown, 'false'))
    step(() => editor.undo.undo())

    if (reader === 'a resumed one') paged = paged.resume()
    const [other] = instancesIn(paged.load(1))

    expect(editor.graph).toBe(graph)
    expect(graph.getNode(dot.id)).toBe(dot)
    step(() => editor.undo.redo())
    step(() => editor.undo.undo())
    expect(seen).toEqual([true, false, true, false, true])
    expect(graph.getChildren(other.id)[0].visible).toBe(true)
  }
)
