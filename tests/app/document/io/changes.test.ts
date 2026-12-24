import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { exportFigFile, populateFigPage, readFigFile } from '@kalka/core/io/formats/fig'
import { computeAllLayouts } from '@kalka/core/layout'
import { SceneGraph } from '@kalka/scene-graph'

import { createDocumentChanges } from '@/app/document/io/changes'

const disposals: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
})

/** An editor whose document holds one layer, saved as it is. */
function savedDocument(graph?: SceneGraph) {
  const editor = createEditor({ graph })
  const page = editor.state.currentPageId
  const layer = editor.graph.createNode('RECTANGLE', page, { name: 'Card', width: 10 }).id
  const changes = createDocumentChanges(editor)
  disposals.push(changes.dispose, editor.dispose)
  return {
    editor,
    page,
    layer,
    changes,
    resize: (width: number) => editor.updateNodeWithUndo(layer, { width }, 'Resize'),
    /** Whether there is something to save, once what changed in this task is accounted for. */
    async isDirty() {
      await Promise.resolve()
      return changes.hasUnsavedChanges()
    }
  }
}

describe('what makes a document unsaved', () => {
  test('an edit or a step of the history does, drawing or selecting does not', async () => {
    const { editor, layer, changes, isDirty } = savedDocument()
    editor.requestRender()
    editor.requestRepaint()
    editor.select([layer])
    editor.clearSelection()
    expect(await isDirty()).toBe(false)

    editor.createShape('RECTANGLE', 0, 0, 100, 100)
    expect(await isDirty()).toBe(true)
    changes.markSaved()
    expect(await isDirty()).toBe(false)

    const nothing = () => undefined
    editor.undo.record({ label: 'Rename a variable', forward: nothing, inverse: nothing })
    expect(await isDirty()).toBe(true)
  })

  test('laying a page out does not, unless an edit called for it', async () => {
    const { editor, page, changes, isDirty } = savedDocument()
    const { graph } = editor
    const row = graph.createNode('FRAME', page, {
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      itemSpacing: 5,
      width: 1
    }).id
    for (const width of [30, 60]) graph.createNode('RECTANGLE', row, { width, height: 10 })
    changes.markSaved()
    computeAllLayouts(graph, page)
    expect(graph.getNode(row)?.width).toBe(95)
    expect(await isDirty()).toBe(false)

    graph.updateNode(row, { itemSpacing: 10 })
    computeAllLayouts(graph, page)
    expect(await isDirty()).toBe(true)
  })

  test("reading another page's layers from the file does not", async () => {
    const written = new SceneGraph()
    written.createNode('RECTANGLE', written.addPage('Icons').id, { name: 'Arrow' })
    const bytes = await exportFigFile(written)
    const file = new File([new Uint8Array(bytes)], 'kit.fig')
    const graph = await readFigFile(file, { populate: 'first-page' })
    const { isDirty } = savedDocument(graph)
    const icons = graph.getPages()[1]
    expect(populateFigPage(graph, icons.id)).toBe(true)
    computeAllLayouts(graph, icons.id)
    expect(graph.getChildren(icons.id).map(({ name }) => name)).toEqual(['Arrow'])
    expect(await isDirty()).toBe(false)
    graph.createNode('RECTANGLE', icons.id)
    expect(await isDirty()).toBe(true)
  })
})

describe('a save that takes time', () => {
  test('leaves unsaved what was edited after it started', async () => {
    const { resize, changes, isDirty } = savedDocument()
    resize(20)
    const saving = changes.capture()
    resize(30)
    changes.markSaved(saving)
    expect(await isDirty()).toBe(true)
    changes.markSaved()
    expect(await isDirty()).toBe(false)
    changes.markChanged()
    expect(await isDirty()).toBe(true)
  })

  test.each([
    ['before', [0, 1]],
    ['after', [1, 0]]
  ])('counts even when an earlier one ends %s it', async (_, order) => {
    const { editor, resize, changes, isDirty } = savedDocument()
    const saves: number[] = []
    for (const width of [30, 40]) {
      resize(width)
      saves.push(changes.capture())
    }
    for (const index of order) changes.markSaved(saves[index])
    expect(await isDirty()).toBe(false)

    // The history knows the newest one, and comes back to it.
    resize(50)
    expect(await isDirty()).toBe(true)
    editor.undoAction()
    expect(await isDirty()).toBe(false)
  })
})

describe('coming back to what was saved', () => {
  test('by undo or by redo leaves nothing to save', async () => {
    const { editor, resize, changes, isDirty } = savedDocument()
    resize(20)
    changes.markSaved()
    resize(30)
    editor.undoAction()
    expect(await isDirty()).toBe(false)
    editor.undoAction()
    expect(await isDirty()).toBe(true)
    editor.redoAction()
    expect(await isDirty()).toBe(false)
  })

  test("is not enough once a collaborator's change, which has no step here, came in", async () => {
    const { editor, layer, resize, isDirty } = savedDocument()
    editor.graph.updateNode(layer, { name: 'Renamed by someone else' })
    expect(await isDirty()).toBe(true)
    resize(30)
    editor.undoAction()
    expect(await isDirty()).toBe(true)
  })

  test('is out of reach once an edit replaced the steps that led there', async () => {
    const { editor, resize, changes, isDirty } = savedDocument()
    resize(20)
    changes.markSaved()
    editor.undoAction()
    resize(40)
    editor.undoAction()
    expect(await isDirty()).toBe(true)
  })

  test('works after typing, whose one step is recorded when it ends', async () => {
    const { editor, layer, isDirty } = savedDocument()
    const type = (name: string, width: number) => editor.graph.updateNode(layer, { name, width })
    editor.state.editingTextId = layer
    type('He', 20)
    expect(await isDirty()).toBe(true)
    type('Hello', 50)
    expect(await isDirty()).toBe(true)
    editor.state.editingTextId = null
    editor.undo.push({
      label: 'Edit text',
      forward: () => type('Hello', 50),
      inverse: () => type('Card', 10)
    })
    expect(await isDirty()).toBe(true)
    editor.undoAction()
    expect(await isDirty()).toBe(false)
  })
})
