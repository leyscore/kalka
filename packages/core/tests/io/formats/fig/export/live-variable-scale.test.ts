import { expect, setDefaultTimeout, test } from 'bun:test'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { openGold, openWhole } from '#core-tests/helpers/fig/gold'

import { createEditor } from '@kalka/core/editor'
import { exportFigFile } from '@kalka/core/io'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { named } from '../roundtrip/reopen'

// The file has 550 KB, and the browser lays it out again after each edit.
setDefaultTimeout(20_000)

/** The input of the file is an instance made a little smaller than its component. */
const SCALE = 0.8908441662788391

/** The row of tags in an input, whose padding is a variable. */
function tagsIn(graph: SceneGraph, parentId: string): SceneNode[] {
  return graph.getChildren(parentId).flatMap((layer) => {
    const isBound = layer.name === 'Tags' && layer.boundVariables.paddingLeft
    return [...(isBound ? [layer] : []), ...tagsIn(graph, layer.id)]
  })
}

test('padding set by a variable follows it at the scale of the instance, and once saved', async () => {
  const { graph, input } = openGold()
  const [tags, ...others] = tagsIn(graph, input.id)
  expect(others).toEqual([])
  const variableId = tags.boundVariables.paddingLeft
  const mode = graph.getNodeVariableModeId(
    tags.id,
    graph.variables.get(variableId)?.collectionId ?? ''
  )
  const expectPaddingOf = ({ paddingLeft, variableBindingScales }: SceneNode, value: number) => {
    expect(paddingLeft).toBeCloseTo(value * SCALE, 6)
    expect(variableBindingScales.paddingLeft).toBeCloseTo(SCALE, 6)
  }
  expect(graph.resolveVariable(variableId, mode)).toBe(8)
  expectPaddingOf(tags, 8)

  const editor = createEditor({ graph })
  editor.updateVariableValue(variableId, mode, 16)
  expectPaddingOf(tags, 16)
  // Where the browser puts the first tag, in 64ths of a pixel.
  expect(graph.getChildren(tags.id)[0].x).toBeCloseTo(16 * SCALE, 1)
  editor.undo.undo()
  expectPaddingOf(tags, 8)
  editor.undo.redo()
  expectPaddingOf(tags, 16)

  editor.updateNodeWithUndo(input.id, { name: 'Edited input' })
  const { graph: reopened } = openWhole(bufferOf(await exportFigFile(graph)))
  const saved = tagsIn(reopened, named(reopened, 'Edited input').id)
  expect(saved).toHaveLength(1)
  expectPaddingOf(saved[0], 16)
})
