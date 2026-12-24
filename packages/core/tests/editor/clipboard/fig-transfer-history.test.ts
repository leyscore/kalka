import { beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined, getNodeOrThrow } from '#core-tests/helpers/assert'
import { CapturedFigRecords, readFixture } from '#core-tests/helpers/fig/fixtures'
import { box, stage } from '#core-tests/helpers/stage'

import { buildFigmaClipboardHTML } from '@kalka/core/clipboard'
import { initCodec } from '@kalka/core/kiwi'
import { materializeFigFragment } from '@kalka/fig'
import { CommittedGraphEventError } from '@kalka/scene-graph'

// An instance recorded in Figma whose component holds another, with a padding bound to a variable.
const INSTANCE = '293733:8'
let copied = ''

beforeAll(async () => {
  await initCodec()
  const { nodeChanges, blobs } = readFixture(
    'nested-binding-ownership-records.json',
    CapturedFigRecords
  )
  const { graph, sources } = materializeFigFragment(
    nodeChanges,
    blobs.map((blob) => Uint8Array.fromBase64(blob))
  )
  const instance = getNodeOrThrow(graph, expectDefined(sources.get(INSTANCE), 'the instance'))
  copied = expectDefined(await buildFigmaClipboardHTML([instance], graph), 'what was copied')
})

/** Pastes the instance next to a selected layer, or in its place. */
async function paste(replaceSelection: boolean, listenerFails: boolean) {
  const drawn = stage([box('Selected', { x: 100, y: 100, width: 40, height: 40 })])
  const { editor, select, result } = drawn
  const { graph } = editor
  const everything = () => ({
    layers: new Set(graph.nodeIds()),
    variables: [...graph.variables.keys()],
    collections: [...graph.variableCollections.keys()]
  })
  select('Selected')
  const before = everything()

  const deafen = graph.onNodeEvents({
    created: () => {
      if (listenerFails) throw new Error('a listener failed')
    }
  })
  const pasting = editor.pasteFromHTML(copied, undefined, { replaceSelection })
  if (listenerFails) await expect(pasting).rejects.toBeInstanceOf(CommittedGraphEventError)
  else await pasting
  deafen()

  const { id: placedId } = result()
  /** The pasted instance and all that it needs. */
  const look = () => {
    const placed = getNodeOrThrow(graph, placedId)
    const [inner] = graph.getChildren(placedId)
    return {
      place: [placed.x, placed.y],
      padding: inner.paddingLeft,
      component: graph.hasNode(placed.componentId ?? ''),
      variable: graph.variables.has(inner.boundVariables.paddingLeft),
      replaced: !graph.hasNode(drawn.id('Selected'))
    }
  }
  return { ...drawn, before, everything, look, placedId }
}

describe.each([false, true])('pasted from Figma, replacing the selection: %p', (replace) => {
  test.each([
    ['', false],
    [', even when a listener fails', true]
  ])('an instance brings its component and variables, both ways%s', async (_, listenerFails) => {
    const { editor, before, everything, look } = await paste(replace, listenerFails)
    const pasted = look()
    expect(pasted).toMatchObject({
      padding: 6,
      component: true,
      variable: true,
      replaced: replace
    })
    editor.undoAction()
    expect(everything()).toEqual(before)
    editor.redoAction()
    expect(look()).toEqual(pasted)
  })
})

test('redoing the paste over a layer that took its id fails, and changes nothing', async () => {
  const { editor, page, placedId, everything } = await paste(true, false)
  editor.undo.undo()
  editor.graph.createNodeWithId(placedId, 'RECTANGLE', page)
  const taken = everything()
  expect(() => editor.undo.redo()).toThrow('Transfer identity collision')
  expect(everything()).toEqual(taken)
})
