import { expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { CapturedFigRecords, readFixture } from '#core-tests/helpers/fig/fixtures'

import { SceneGraph } from '@kalka/scene-graph'

import { prepareClipboardImport } from '#core/clipboard/fig-import'

/** Copied from Figma: an instance whose nested instance takes its padding from a variable. */
const CARD = '293733:8'
const { nodeChanges, blobs } = readFixture(
  'nested-binding-ownership-records.json',
  CapturedFigRecords
)

test('a prepared paste places, takes back and places again what Figma copied', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const copied = {
    nodes: nodeChanges,
    blobs: blobs.map((blob) => Uint8Array.fromBase64(blob))
  }
  const offset = { x: 20, y: 30 }
  const paste = prepareClipboardImport(copied, { graph, parentId: page, offset })
  const { nodeIds, rootIds } = paste.plan
  const card = nodeIds.get(paste.sourceIds.get(CARD) ?? '') ?? ''

  /** What the document holds of the paste. */
  const pasted = () => {
    const instance = graph.getNode(card)
    return {
      roots: graph.getChildren(page).length,
      variables: graph.variables.size > 0,
      instance: instance !== undefined,
      component: graph.getNode(instance?.componentId ?? '') !== undefined
    }
  }
  const nothing = { roots: 0, variables: false, instance: false, component: false }
  expect(pasted()).toEqual(nothing)

  paste.commit()
  const everything = pasted()
  expect(everything).toMatchObject({ variables: true, instance: true, component: true })
  expect(everything.roots).toBeGreaterThan(0)
  expect(rootIds.every((id) => graph.getNode(id))).toBe(true)
  const [nested] = graph.getChildren(card)
  expect(nested.paddingLeft).toBe(6)
  expectDefined(graph.variables.get(nested.boundVariables.paddingLeft), 'variable of the padding')

  paste.capture()
  paste.undo()
  expect(pasted()).toEqual(nothing)
  paste.redo()
  expect(pasted()).toEqual(everything)
})
