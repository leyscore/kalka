import { beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import {
  at,
  box,
  component,
  frame,
  oval,
  stage,
  type Drawing,
  type Stack
} from '#core-tests/helpers/stage'

import { buildFigmaClipboardHTML, buildKalkaClipboardHTML } from '@kalka/core/clipboard'
import { initCodec } from '@kalka/kiwi/fig/codec'
import type { SceneNode } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'

beforeAll(initCodec)

/** The layer as it is copied from another document. */
function copiedInKalka(what: Drawing): string {
  const { editor, layer } = stage([what])
  return buildKalkaClipboardHTML([layer(what.look.name ?? '')], editor.graph)
}
const NEW = box('New', at(0, 0, 20, 20))

/** A layer to replace between two others, in a frame, and what a paste over the selection does. */
function shelf(old: Partial<SceneNode> = {}) {
  const drawn = stage([
    frame(
      'Shelf',
      at(50, 50, 300, 300),
      box('Left'),
      oval('Old', { ...at(100, 100, 40, 40), ...old }),
      box('Right')
    ),
    frame('Crate', at(400, 100, 80, 80), box('In the crate'))
  ])
  const { editor } = drawn
  return {
    ...drawn,
    pasteOver: (html: string) => editor.pasteFromHTML(html, undefined, { replaceSelection: true })
  }
}

describe('a paste over the selected layers', () => {
  test('takes the place of one, among the layers around it, in one step', async () => {
    const { editor, select, stack, selected, result, id, pasteOver } = shelf()
    const crate: Stack[number] = ['Crate', ['In the crate']]
    const before: Stack = [['Shelf', ['Left', 'Old', 'Right']], crate]
    const after: Stack = [['Shelf', ['Left', 'New', 'Right']], crate]
    select('Old')
    await pasteOver(copiedInKalka(NEW))
    expect(stack()).toEqual(after)
    const pasted = result().id
    editor.undoAction()
    expect(stack()).toEqual(before)
    expect(selected()).toEqual(['Old'])
    expect(result().id).toBe(id('Old'))
    editor.redoAction()
    expect(stack()).toEqual(after)
    expect(selected()).toEqual(['New'])
    expect(result().id).toBe(pasted)
  })

  test('takes the place of a frame selected with a layer in it, on the page', async () => {
    const { select, stack, result, page, pasteOver } = shelf()
    select('Crate', 'In the crate')
    await pasteOver(copiedInKalka(NEW))
    expect(stack()).toEqual([['Shelf', ['Left', 'Old', 'Right']], 'New'])
    expect(result()).toMatchObject({ parentId: page, x: 400, y: 100 })
  })

  test('keeps what is inside the pasted layer', async () => {
    const { select, stack, pasteOver } = shelf()
    select('Crate')
    await pasteOver(copiedInKalka(frame('Box', at(0, 0, 40, 40), box('Gift', at(5, 6)))))
    expect(stack()[1]).toEqual(['Box', ['Gift']])
  })

  test('is an ordinary one when they are all locked', async () => {
    const { layer, select, selected, pasteOver } = shelf({ locked: true })
    select('Old')
    await pasteOver(copiedInKalka(NEW))
    expect(layer('Old').name).toBe('Old')
    expect(selected()).toEqual(['New'])
  })
})

// As in Figma (desktop 126): from the same corner of the frame, however that is turned.
const turns: Partial<SceneNode>[] = [
  { rotation: 0 },
  { rotation: 90 },
  { rotation: -45 },
  { flipY: true }
]

test.each(turns)('in a frame with %p, a copy starts where the layer did', async (turn) => {
  const { editor, id, select, result, pasteOver } = shelf()
  editor.graph.updateNode(id('Shelf'), turn)
  select('Old')
  await pasteOver(copiedInKalka(NEW))
  expect(result()).toMatchObject({ parentId: id('Shelf'), x: 100, y: 100 })
})

test.each(turns)('in a frame with %p, a copy from Figma looks as it did there', async (turn) => {
  const source = stage([box('New', { ...at(0, 0, 20, 20), rotation: 30 })])
  const html = await buildFigmaClipboardHTML([source.layer('New')], source.editor.graph)
  const { editor, id, select, result, pasteOver } = shelf()
  editor.graph.updateNode(id('Shelf'), turn)
  select('Old')
  await pasteOver(expectDefined(html, 'the Figma copy'))

  const pasted = result()
  expect(pasted.parentId).toBe(id('Shelf'))
  // A turn of 30°, with nothing left of the frame's own.
  const [a, c, , b, d] = getWorldMatrix(pasted, editor.graph)
  const [cos, sin] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)]
  for (const [index, value] of [cos, sin, -sin, cos].entries())
    expect([a, b, c, d][index]).toBeCloseTo(value, 2)
})

test('an instance does not go into its own component, even to replace a layer', async () => {
  const { editor, page, place, select, layer, result, id } = stage([
    component('Card', at(0, 0, 200, 200), frame('Inner', at(0, 0, 100, 100), oval('Old')))
  ])
  place('Card', 'Placed', undefined, { x: 400 })
  select('Placed')
  const { snapshot } = await editor.prepareCopy()
  select('Old')
  await editor.pasteSnapshot(expectDefined(snapshot, 'the copy'), undefined, {
    replaceSelection: true
  })
  const pasted = result().id
  const look = () => {
    const node = editor.graph.getNode(pasted)
    return [node?.type, node?.componentId, node?.parentId, layer('Inner').childIds.length]
  }
  const after = ['INSTANCE', id('Card'), page, 0]
  expect(look()).toEqual(after)
  editor.undoAction()
  editor.redoAction()
  expect(look()).toEqual(after)
})
