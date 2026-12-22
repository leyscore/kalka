import { describe, expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'
import { at, box, doAndUndo, frame, stage, words } from '#core-tests/helpers/stage'

// Every step finds its layers by id, so one that is made again must have the id it had.

const card = () =>
  stage([
    frame('Card', at(50, 60, 200, 150), words('Title', { text: 'Hello' }), box('Badge')),
    box('Other')
  ])

/** All there is on the page, by id. */
function everything({ editor, page }: ReturnType<typeof card>) {
  const { graph } = editor
  const read = (id: string): unknown => {
    const { name, x, y, text, childIds } = graph.getNode(id) ?? {}
    return { id, name, x, y, text, inside: childIds?.map(read) }
  }
  return read(page)
}

describe('undo and redo', () => {
  test('go through a new shape, its copy and their moves, all with the ids they had', () => {
    const drawn = card()
    const { editor } = drawn
    const states = [everything(drawn)]
    const move = (id: string, x: number, y: number) => {
      const { x: fromX, y: fromY } = getNodeOrThrow(editor.graph, id)
      editor.graph.updateNode(id, { x, y })
      editor.commitMove(new Map([[id, { x: fromX, y: fromY }]]))
      states.push(everything(drawn))
    }
    const shape = editor.createShape('FRAME', 100, 100, 50, 50)
    states.push(everything(drawn))
    move(shape, 300, 50)
    editor.select([shape])
    editor.duplicateSelected()
    states.push(everything(drawn))
    const [copy] = editor.state.selectedIds
    expect(copy).not.toBe(shape)
    move(copy, 500, 200)

    for (const state of states.toReversed().slice(1)) {
      editor.undoAction()
      expect(everything(drawn)).toEqual(state)
    }
    for (const state of states.slice(1)) {
      editor.redoAction()
      expect(everything(drawn)).toEqual(state)
    }
  })

  test.each(['duplicateSelected', 'deleteSelected'] as const)(
    'bring back all that is in a frame: %s',
    (act) => {
      const drawn = card()
      drawn.select('Card')
      doAndUndo(
        drawn.editor,
        () => everything(drawn),
        () => drawn.editor[act]()
      )
      expect(drawn.stack()).toHaveLength(act === 'deleteSelected' ? 1 : 3)
    }
  )
})

describe('a page put back as it was remembered', () => {
  test('has the layers deleted since, with their ids', () => {
    const drawn = card()
    const { editor, id } = drawn
    const before = everything(drawn)
    const remembered = editor.snapshotPage()
    editor.graph.deleteNode(id('Card'))
    editor.restorePageFromSnapshot(remembered)
    expect(everything(drawn)).toEqual(before)
  })

  test('leaves a layer on the page it went to, and has a copy of it', () => {
    const { editor, page, id, stack } = card()
    const { graph } = editor
    const before = stack()
    const elsewhere = graph.addPage('Elsewhere').id
    const remembered = editor.snapshotPage(page)
    graph.reparentNode(id('Card'), elsewhere)
    editor.restorePageFromSnapshot(remembered)

    expect(graph.getNode(elsewhere)?.childIds).toEqual([id('Card')])
    expect(graph.getNode(id('Card'))?.childIds).toEqual([id('Title'), id('Badge')])
    expect(stack()).toEqual(before)
    const copy = graph.getChildren(page).find(({ name }) => name === 'Card')
    expect(copy?.id).not.toBe(id('Card'))
    expect(graph.getChildren(copy?.id ?? '')[0].text).toBe('Hello')
  })
})
