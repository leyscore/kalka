import { expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'

import { createEditor, type Editor } from '@kalka/core/editor'

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const FILL = {
  type: 'SOLID' as const,
  color: { r: 1, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  blendMode: 'NORMAL' as const
}

/** An instance on the page, with its layers, and an edit to the component that reaches it. */
function instanceOnPage() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const card = graph.createNode('COMPONENT', page, { width: 300, height: 200, fills: [FILL] })
  const box = graph.createNode('RECTANGLE', card.id, { width: 40, height: 40, fills: [FILL] })
  const copy = graph.createInstance(card.id, page)
  if (!copy) throw new Error('No instance')
  const [layer] = copy.childIds
  const editComponent = async () => {
    editor.updateNodeWithUndo(box.id, { opacity: 0.5 })
    await settle()
  }
  return { editor, instance: copy.id, layer, editComponent }
}

type Edit = (editor: Editor, ids: { instance: string; layer: string }) => void
const EDITS: [
  string,
  Edit,
  (editor: Editor, ids: { instance: string; layer: string }) => unknown
][] = [
  [
    'a removed fill',
    (editor, { layer }) => {
      editor.select([layer])
      editor.removeFillSelected()
    },
    (editor, { layer }) => getNodeOrThrow(editor.graph, layer).fills
  ],
  [
    'a fill swapped for a stroke',
    (editor, { layer }) => {
      editor.select([layer])
      editor.swapFillAndStrokeSelected()
    },
    (editor, { layer }) => {
      const { fills, strokes } = getNodeOrThrow(editor.graph, layer)
      return { fills, strokes }
    }
  ],
  [
    'auto layout',
    (editor, { instance }) => editor.setLayoutMode(instance, 'VERTICAL'),
    (editor, { instance }) => getNodeOrThrow(editor.graph, instance).layoutMode
  ]
]

test.each(EDITS)('%s in an instance stays when its component is edited', async (_, edit, read) => {
  const { editor, editComponent, ...ids } = instanceOnPage()
  const original = structuredClone(read(editor, ids))
  edit(editor, ids)
  const edited = structuredClone(read(editor, ids))
  expect(edited).not.toEqual(original)

  await editComponent()
  expect(read(editor, ids)).toEqual(edited)

  editor.undoAction()
  editor.undoAction()
  await editComponent()
  expect(read(editor, ids)).toEqual(original)
  expect(getNodeOrThrow(editor.graph, ids.instance).instanceOverrides.self.size).toBe(0)
  expect(getNodeOrThrow(editor.graph, ids.instance).instanceOverrides.descendants.size).toBe(0)
})
