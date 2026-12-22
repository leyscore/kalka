import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { createEditor } from '#core/editor/create'
import {
  applyFigPopulationDelta,
  buildFigPopulationDelta,
  installFigMutationJournal
} from '#core/kiwi/fig/population/delta'

/** A document held twice, as the worker and the editor hold it. */
function twice(draw: (graph: SceneGraph, pageId: string) => void) {
  const worker = new SceneGraph()
  const pageId = worker.getPages()[0].id
  draw(worker, pageId)
  const editor = new SceneGraph()
  editor.rootId = worker.rootId
  editor.nodes = structuredClone(worker.nodes)
  return {
    worker,
    editor,
    pageId,
    /** What the worker sends after doing `work`. */
    changesOf(work: () => void) {
      const journal = installFigMutationJournal(worker)
      work()
      journal.stop()
      return buildFigPopulationDelta(worker, journal, [pageId])
    }
  }
}

test('what the worker creates, changes and deletes reaches the document, its index and its views', () => {
  const ids = { kept: '', gone: '' }
  const { worker, editor, pageId, changesOf } = twice((graph, page) => {
    ids.kept = graph.createNode('RECTANGLE', page, { name: 'Draft' }).id
    ids.gone = graph.createNode('RECTANGLE', page).id
  })
  let componentId = ''
  let copyId = ''

  const delta = changesOf(() => {
    worker.updateNode(ids.kept, { name: 'Final', visible: false, x: 12 })
    worker.deleteNode(ids.gone)
    componentId = worker.createNode('COMPONENT', pageId).id
    copyId = worker.createNode('INSTANCE', pageId, { componentId }).id
  })

  expect(delta.created.map(([id]) => id)).toEqual([componentId, copyId])
  expect(new Map(delta.updated).get(ids.kept)).toMatchObject({
    name: 'Final',
    visible: false,
    x: 12
  })
  expect(delta.deleted).toEqual([ids.gone])

  const seen: string[] = []
  editor.onNodeEvents({
    created: ({ id }) => seen.push(`+${id}`),
    updated: (id) => seen.push(`~${id}`),
    deleted: (id) => seen.push(`-${id}`)
  })
  applyFigPopulationDelta(editor, delta)

  expect(editor.getNode(ids.kept)).toMatchObject({ name: 'Final', visible: false, x: 12 })
  expect(editor.hasNode(ids.gone)).toBeFalse()
  expect(editor.getNode(copyId)?.componentId).toBe(componentId)
  expect([...(editor.instanceIndex.get(componentId) ?? [])]).toEqual([copyId])
  expect(seen).toEqual(
    expect.arrayContaining([`~${ids.kept}`, `-${ids.gone}`, `+${componentId}`, `+${copyId}`])
  )
})

test('loading a component leaves the text of its copies, which a real edit still changes', async () => {
  const ids = { component: '', label: '', copy: '' }
  const { worker, editor, changesOf } = twice((graph, page) => {
    ids.component = graph.createNode('COMPONENT', page).id
    ids.label = graph.createNode('TEXT', ids.component, { text: 'Name' }).id
    ids.copy = graph.createNode('INSTANCE', page, { componentId: ids.component }).id
  })
  const open = createEditor({ graph: editor })
  try {
    const delta = changesOf(() => {
      worker.populateInstanceChildren(ids.copy, ids.component, 'fig-import')
      worker.updateNode(worker.getChildren(ids.copy)[0].id, { text: 'Ada' })
      worker.updateNode(ids.label, { width: 120 })
    })
    applyFigPopulationDelta(editor, delta)
    await Promise.resolve()
    const textOfCopy = () => editor.getChildren(ids.copy).map(({ text }) => text)
    expect(textOfCopy()).toEqual(['Ada'])

    editor.updateNode(ids.label, { text: 'Full name' })
    await Promise.resolve()

    expect(textOfCopy()).toEqual(['Full name'])
  } finally {
    open.dispose()
  }
})
