import { describe, expect, test } from 'bun:test'

import { draw, PagedFile } from '#core-tests/helpers/fig/file'
import { add } from '#core-tests/helpers/sketch'

/** Widens the first layer of an instance, as Figma does for one that fills a resized instance. */
const DERIVED_WIDTH = 150

describe('the size Figma derived for a layer in an instance', () => {
  test('stays as another page with an instance of the component is read', async () => {
    const paged = new PagedFile(
      await draw((graph, page) => {
        const field = add(graph, 'COMPONENT', 'Field', { width: 200 })
        add(graph, 'RECTANGLE', 'Box', { width: 100, height: 20 }, field)
        const [box] = graph.getChildren(graph.createInstance(field.id, page.id)?.id ?? '')
        graph.updateNode(box.id, { width: DERIVED_WIDTH })
        graph.createInstance(field.id, graph.addPage('Annex').id)
      }),
      // As in the app.
      { derivedBounds: true }
    )
    const instance = paged.load(0).find(({ type }) => type === 'INSTANCE')
    const boxWidth = () => paged.graph.getChildren(instance?.id ?? '')[0].width
    expect(boxWidth()).toBe(DERIVED_WIDTH)

    paged.load(1)

    expect(boxWidth()).toBe(DERIVED_WIDTH)
  })

  test('gives way to an edit made to the component since the file was opened', async () => {
    const paged = new PagedFile(
      await draw((graph) => {
        const icon = add(graph, 'COMPONENT', 'Icon', { width: 100 })
        add(graph, 'RECTANGLE', 'Shape', { width: 100, height: 20 }, icon)
        const row = add(graph, 'COMPONENT', 'Row', { width: 300 })
        graph.createInstance(icon.id, row.id)
        const placed = graph.createInstance(row.id, graph.addPage('Screens').id)
        const [iconInRow] = graph.getChildren(placed?.id ?? '')
        graph.updateNode(iconInRow.id, { width: DERIVED_WIDTH })
      }),
      { derivedBounds: true }
    )
    const { graph } = paged
    const row = paged.load(0).find(({ name }) => name === 'Row')
    const [icon] = graph.getChildren(row?.id ?? '')
    graph.updateNode(icon.id, { width: 120 })
    expect(icon.source.editedFields).toContain('width')

    const [placed] = paged.load(1)

    expect(graph.getChildren(placed.id)[0].width).toBe(120)
  })
})

/**
 * Syncing a component goes through each of its instances, also those of the pages read before,
 * whose sizes Figma derived. On a large design kit it was most of the time a page took to read.
 */
describe('reading a page of eight instances', () => {
  async function badges() {
    const paged = new PagedFile(
      await draw((graph) => {
        const badge = add(graph, 'COMPONENT', 'Badge')
        add(graph, 'TEXT', 'Label', { text: 'Beta' }, badge)
        const screens = graph.addPage('Screens')
        for (let left = 8; left > 0; left--) graph.createInstance(badge.id, screens.id)
      })
    )
    const { graph } = paged
    const synced = { instances: [] as string[], components: [] as string[] }
    const syncInstance = graph.syncInstance.bind(graph)
    graph.syncInstance = (id) => {
      synced.instances.push(id)
      return syncInstance(id)
    }
    const syncInstances = graph.syncInstances.bind(graph)
    graph.syncInstances = (id) => {
      synced.components.push(id)
      return syncInstances(id)
    }
    const [badge] = paged.load(0)
    /** The ids of the instances, once they are read. */
    const read = () => {
      const instances = paged.load(1)
      expect(instances.map(({ id }) => graph.getChildren(id)[0].text)).toEqual(
        Array.from({ length: 8 }, () => 'Beta')
      )
      return instances.map(({ id }) => id)
    }
    return { graph, badge, synced, read }
  }

  test('syncs each of them once, and no other, when the document was edited', async () => {
    const { graph, badge, synced, read } = await badges()
    graph.updateNode(badge.id, { name: 'Edited badge' })

    const ids = read()

    expect(synced.instances.toSorted()).toEqual(ids.toSorted())
    expect(synced.components).toEqual([])
  })

  test('syncs none when only a layout wrote in the document', async () => {
    const { graph, badge, synced, read } = await badges()
    graph.applyDerivedLayoutDuring(() => graph.updateNode(badge.id, { height: badge.height + 1 }))

    read()

    expect(synced).toEqual({ instances: [], components: [] })
  })
})
