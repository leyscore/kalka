import { describe, expect, test } from 'bun:test'

import { paintOf } from '#core-tests/helpers/sketch'

import { createEditor } from '@kalka/core/editor'
import { readKalkaFolder, writeKalkaFolder } from '@kalka/core/io/formats/kalka'
import { getSharedStyles, SceneGraph } from '@kalka/scene-graph'

const RED = paintOf({ r: 1, g: 0, b: 0, a: 1 })

/** A document whose second page uses the colour style made on its first. */
function setup() {
  const graph = new SceneGraph()
  const editor = createEditor({ graph })
  const [first] = graph.getPages()
  const second = graph.addPage('Second')
  const box = (pageId: string, name: string) =>
    graph.createNode('RECTANGLE', pageId, { name, fills: [{ ...RED }] })
  const made = box(first.id, 'Made here')
  const used = box(second.id, 'Used there')
  const style = editor.createSharedStyle('fill', 'Brand', [made.id, used.id])
  if (!style) throw new Error('No style')
  return { graph, editor, first, second, made, used, style }
}

const pageNames = (graph: SceneGraph) => graph.getPages().map(({ name }) => name)

describe('where a document keeps its shared styles', () => {
  test('selecting everything on a page and deleting it leaves the styles', () => {
    const { graph, editor, made, style } = setup()
    editor.selectAll()
    expect([...editor.state.selectedIds]).toEqual([made.id])
    editor.deleteSelected()
    expect(getSharedStyles(graph, 'fill')).toEqual([style])
  })

  test('deleting the page a style was made on leaves the style to the others', () => {
    const { graph, editor, first, used, style } = setup()
    editor.deletePage(first.id)
    expect(getSharedStyles(graph, 'fill')).toEqual([style])
    editor.updateSharedStyle(style.nodeId, {
      fills: [{ ...RED, color: { r: 0, g: 0, b: 1, a: 1 } }]
    })
    expect(graph.getNode(used.id)?.fills[0]?.color).toEqual({ r: 0, g: 0, b: 1, a: 1 })
  })

  test('duplicating a page does not duplicate the styles made on it', () => {
    const { graph, editor, first, style } = setup()
    editor.duplicatePage(first.id)
    expect(getSharedStyles(graph, 'fill')).toEqual([style])
  })

  test('styles an earlier version saved on a page leave it when the document opens', async () => {
    const { graph, first, style } = setup()
    graph.reorderChild(style.nodeId, first.id, 0)
    const files = await writeKalkaFolder(graph)
    const opened = readKalkaFolder(new Map(files.map(({ path, content }) => [path, content])))
    const definition = opened.getNode(style.nodeId)
    expect(getSharedStyles(opened, 'fill')).toEqual([style])
    expect(opened.getNode(definition?.parentId ?? '')?.internalOnly).toBe(true)
    expect(opened.getChildren(first.id).map(({ name }) => name)).toEqual(['Made here'])
  })

  test('pages move and come back in their place beside the page kept out of sight', () => {
    const { graph, editor, first } = setup()
    editor.addPage('Third')
    editor.movePage(first.id, 1)
    expect(pageNames(graph)).toEqual(['Second', 'Page 1', 'Third'])
    editor.undo.undo()
    expect(pageNames(graph)).toEqual(['Page 1', 'Second', 'Third'])
    const last = editor.addPage('Fourth')
    editor.deletePage(last)
    editor.undo.undo()
    expect(pageNames(graph)).toEqual(['Page 1', 'Second', 'Third', 'Fourth'])
    editor.movePage(first.id, 2)
    expect(pageNames(graph)).toEqual(['Second', 'Third', 'Page 1', 'Fourth'])
  })
})
