import { expect, setDefaultTimeout, test } from 'bun:test'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { openGold, openWhole } from '#core-tests/helpers/fig/gold'

import { createEditor } from '@kalka/core/editor'
import { exportFigFile } from '@kalka/core/io'
import { initCodec } from '@kalka/core/kiwi'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { named } from '../roundtrip/reopen'

setDefaultTimeout(30_000)

/** The property of a badge that shows its face. */
const SHOWS_FACE = '4270:0'

/** The badges somewhere in a layer, each with the face it shows or hides. */
function badgesIn(graph: SceneGraph, parentId: string): { badge: SceneNode; face: SceneNode }[] {
  return graph.getChildren(parentId).flatMap((badge) => {
    const inner = badgesIn(graph, badge.id)
    if (badge.type !== 'INSTANCE' || badge.name !== '_badge-and-tag') return inner
    const face = graph
      .getChildren(badge.id)
      .find(({ componentPropertyReferences }) =>
        componentPropertyReferences.some(
          ({ propertyId, field }) => propertyId === SHOWS_FACE && field === 'VISIBLE'
        )
      )
    if (!face) throw new Error('A badge without a face')
    return [{ badge, face }, ...inner]
  })
}

test('the faces of badges in a real file are hidden and shown, before and after saving', async () => {
  const { graph, input, unresolved } = openGold()
  const badges = badgesIn(graph, input.id)
  const looks = (document: SceneGraph, shown: typeof badges) =>
    shown.map(({ face: { componentId, width, height } }) => ({
      component: document.getNode(componentId ?? '')?.name,
      width,
      height
    }))
  const visible = (shown: typeof badges) => shown.map(({ face }) => face.visible)
  const before = looks(graph, badges)
  const { width, height } = input

  expect(unresolved).toEqual([])
  expect(before.map(({ component }) => component)).toEqual(['avatar04', 'avatar05', 'avatar06'])
  const [{ badge }] = badges
  expect(badge.componentPropertyAssignments).toMatchObject({
    [SHOWS_FACE]: 'true',
    '4270:3': 'true'
  })

  const editor = createEditor({ graph })
  editor.setInstanceComponentProperty(badge.id, SHOWS_FACE, 'false')
  expect(visible(badges)).toEqual([false, true, true])
  editor.undo.undo()
  expect(visible(badges)).toEqual([true, true, true])
  editor.undo.redo()
  expect(visible(badges)).toEqual([false, true, true])

  await initCodec()
  graph.updateNode(input.id, { name: 'Edited input' })
  const { graph: reopened } = openWhole(bufferOf(await exportFigFile(graph)))
  const savedInput = named(reopened, 'Edited input')
  const saved = badgesIn(reopened, savedInput.id)
  expect(visible(saved)).toEqual([false, true, true])
  expect(looks(reopened, saved)).toEqual(before)
  // The browser laid the input out again when the property changed, in 64ths of a pixel.
  expect(savedInput.width).toBeCloseTo(width, 1)
  expect(savedInput.height).toBeCloseTo(height, 1)

  const editorAfter = createEditor({ graph: reopened })
  editorAfter.setInstanceComponentProperty(saved[1].badge.id, SHOWS_FACE, 'false')
  expect(visible(saved)).toEqual([false, false, true])
  editorAfter.undo.undo()
  expect(visible(saved)).toEqual([false, true, true])
  expect(visible(badges)).toEqual([false, true, true])
})
