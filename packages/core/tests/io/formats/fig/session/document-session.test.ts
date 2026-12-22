import { describe, expect, test } from 'bun:test'

import { bufferOf, draw, PagedFile } from '#core-tests/helpers/fig/file'
import { add } from '#core-tests/helpers/sketch'

import { materializeFigArchive } from '@kalka/fig'
import { CommittedGraphEventError, type SceneGraph } from '@kalka/scene-graph'

/** Each layer with the layers in it. */
const treeOf = (graph: SceneGraph) =>
  new Map([...graph.getAllNodes()].map(({ id, childIds }) => [id, [...childIds]]))

/** What the pages show, without the ids one reading gave the layers. */
function pictureOf(graph: SceneGraph) {
  const picture = (id: string): unknown => {
    const node = graph.getNode(id)
    if (!node) return id
    const { type, name, text, width, height, componentId } = node
    return {
      drawn: [type, name, text, width, height],
      component: componentId && graph.getNode(componentId)?.name,
      inside: node.childIds.map(picture)
    }
  }
  return graph.getPages().map(({ id }) => picture(id))
}

describe('reading a page', () => {
  const twoTexts = () =>
    draw((graph) => {
      add(graph, 'TEXT', 'Title')
      add(graph, 'TEXT', 'Body')
    })

  test('leaves the document alone when a layer of it cannot be created, and can be retried', async () => {
    const paged = new PagedFile(await twoTexts())
    const { graph, session } = paged
    const before = treeOf(graph)
    const heard: string[] = []
    graph.onNodeEvents({ created: ({ id }) => heard.push(id) })
    // Layers of a file are created under the GUIDs they have in it.
    const createNodeWithId = graph.createNodeWithId.bind(graph)
    let left = 1
    graph.createNodeWithId = (...layer) => {
      if (left-- === 0) throw new Error('No room for the second layer')
      return createNodeWithId(...layer)
    }

    expect(() => paged.load(0)).toThrow('No room for the second layer')

    graph.createNodeWithId = createNodeWithId
    expect(treeOf(graph)).toEqual(before)
    expect(heard).toEqual([])
    expect([...session.loadedPageIds]).toEqual([])
    paged.load(0)
    expect(paged.all('TEXT')).toHaveLength(2)
  })

  test('tells of its layers once it is loaded, so that a listener can read another page', async () => {
    const paged = new PagedFile(
      await draw((graph) => {
        add(graph, 'TEXT', 'Title')
        add(graph, 'TEXT', 'Appendix', {}, graph.addPage('Annex'))
      })
    )
    const { session } = paged
    const wasLoaded: boolean[] = []
    paged.graph.onNodeEvents({
      created: ({ name }) => {
        if (name !== 'Title') return
        wasLoaded.push(session.loadedPageIds.has(session.pages[0].id))
        paged.load(1)
      }
    })

    paged.load(0)

    expect(wasLoaded).toEqual([true])
    expect(session.loadedPageIds.size).toBe(2)
    expect(paged.all('TEXT')).toHaveLength(2)
  })

  test('stays loaded when a listener fails, and says so', async () => {
    const paged = new PagedFile(await draw((graph) => void add(graph, 'TEXT', 'Title')))
    paged.graph.onNodeEvents({
      created: () => {
        throw new Error('The listener failed')
      }
    })
    let thrown: unknown
    try {
      paged.load(0)
    } catch (error) {
      thrown = error
    }

    expect(thrown).toBeInstanceOf(CommittedGraphEventError)
    expect(thrown).toMatchObject({ committed: true })
    expect(paged.session.loadedPageIds.has(paged.session.pages[0].id)).toBe(true)
    // Asked again, there is nothing left to read.
    expect(() => paged.load(0)).not.toThrow()
    expect(paged.all('TEXT')).toHaveLength(1)
  })
})

test('pages read last to first give the document that reading it whole does', async () => {
  const file = await draw((graph, screens) => {
    const kit = graph.addPage('Kit')
    const chip = add(graph, 'COMPONENT', 'Chip', {}, kit)
    add(graph, 'TEXT', 'Label', { text: 'New' }, chip)
    graph.createInstance(chip.id, screens.id)
    add(graph, 'RECTANGLE', 'Rule', { width: 80 })
  })
  const paged = new PagedFile(file)

  paged.load(1)
  paged.load(0)

  const whole = pictureOf(materializeFigArchive(bufferOf(file)).graph)
  expect(pictureOf(paged.graph)).toEqual(whole)
  expect(() => paged.session.loadPage('nowhere')).toThrow('Unknown page')
  expect(pictureOf(paged.graph)).toEqual(whole)
  expect(paged.session.loadedPageIds.size).toBe(2)
})

test('reading a page keeps the layers there are, and every edit made to them', async () => {
  const paged = new PagedFile(
    await draw((graph, screens) => {
      add(graph, 'TEXT', 'Title', { text: 'Before' })
      const kit = graph.addPage('Kit')
      add(graph, 'TEXT', 'Note', {}, kit)
      const chip = add(graph, 'COMPONENT', 'Chip', {}, kit)
      add(graph, 'TEXT', 'Label', { text: 'New' }, chip)
      graph.createInstance(chip.id, screens.id)
      graph.createInstance(chip.id, kit.id)
    })
  )
  const { graph } = paged
  expect(paged.all('TEXT')).toEqual([])
  const title = paged.load(0).find(({ name }) => name === 'Title')
  // The instance on this page brought its component along.
  const [chip] = paged.all('COMPONENT')
  if (!title) throw new Error('No title')
  const width = graph.createVariable('Width', 'FLOAT', graph.createCollection('Own').id, 200)
  graph.updateNode(title.id, { text: 'After', width: 123, boundVariables: { width: width.id } })
  graph.updateNode(chip.id, { name: 'Edited chip' })
  const order = paged.layersOn(0).map(({ id }) => id)
  graph.setNodeFieldsRaw(paged.pageId(0), { childIds: order.toReversed() })

  paged.load(1)
  paged.load(0)

  expect(paged.layersOn(0).map(({ id }) => id)).toEqual(order.toReversed())
  expect(graph.getNode(title.id)).toBe(title)
  expect(title).toMatchObject({ text: 'After', width: 123 })
  expect(paged.all('COMPONENT')).toEqual([chip])
  expect(graph.getNode(chip.id)).toBe(chip)
  expect(chip.name).toBe('Edited chip')
  // The title, the note, and the label in the component and its two instances.
  expect(paged.all('TEXT')).toHaveLength(5)
})
