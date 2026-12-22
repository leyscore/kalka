import { expect, test } from 'bun:test'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { record } from '#core-tests/helpers/fig/records'
import { add, box } from '#core-tests/helpers/sketch'

import { exportFigFile } from '@kalka/core/io'
import { materializeDocument, parseFigBuffer } from '@kalka/fig'
import { symbolOverridesOf } from '@kalka/fig/instance-overrides'
import { SceneGraph, setInstanceOverride } from '@kalka/scene-graph'

// A layer can fill its parent along an axis and hug its own layers there. Figma has the first on
// the layer in its parent and the second on its own layout, where hugging wins: the layer shrank
// when opened there, unless its own size along that axis is said to be fixed.

const HUGS = 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'
const hugging = { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' } as const

async function savedAs(graph: SceneGraph, name: string) {
  const { nodeChanges } = parseFigBuffer(bufferOf(await exportFigFile(graph)))
  const saved = nodeChanges.find((change) => change.name === name)
  if (!saved) throw new Error(`"${name}" was not saved`)
  return saved
}

test('a layer that fills its parent is saved with a fixed size along that axis', async () => {
  const graph = new SceneGraph()
  const column = add(graph, 'FRAME', 'Column', { ...box(0, 0, 320, 200), layoutMode: 'VERTICAL' })
  const row = add(
    graph,
    'FRAME',
    'Row',
    { ...box(0, 0, 320, 80), layoutMode: 'HORIZONTAL' },
    column
  )
  const across = { ...hugging, layoutMode: 'HORIZONTAL', layoutAlignSelf: 'STRETCH' } as const
  add(graph, 'FRAME', 'Stretched', across, column)
  add(graph, 'FRAME', 'Growing', { ...hugging, layoutMode: 'VERTICAL', layoutGrow: 1 }, row)

  expect(await savedAs(graph, 'Stretched')).toMatchObject({
    stackChildAlignSelf: 'STRETCH',
    stackPrimarySizing: 'FIXED',
    stackCounterSizing: HUGS
  })
  expect(await savedAs(graph, 'Growing')).toMatchObject({
    stackChildPrimaryGrow: 1,
    stackPrimarySizing: HUGS,
    stackCounterSizing: 'FIXED'
  })
})

test('a layer read from a file keeps the sizing it has there until its layout is edited', async () => {
  const fits = {
    stackPrimarySizing: 'RESIZE_TO_FIT',
    stackCounterSizing: 'RESIZE_TO_FIT'
  } as const
  const { graph, sources } = materializeDocument([
    record(1, 'DOCUMENT'),
    record(2, 'CANVAS', {}, 1),
    record(3, 'FRAME', { name: 'Card', size: { x: 320, y: 200 }, stackMode: 'VERTICAL' }, 2),
    record(
      4,
      'FRAME',
      {
        name: 'Row',
        size: { x: 320, y: 20 },
        stackMode: 'HORIZONTAL',
        stackChildAlignSelf: 'STRETCH',
        ...fits
      },
      3
    )
  ])
  expect(await savedAs(graph, 'Row')).toMatchObject(fits)

  graph.updateNode(sources.get('1:4') ?? '', { primaryAxisSizing: 'HUG' })
  expect((await savedAs(graph, 'Row')).stackPrimarySizing).toBe('FIXED')
})

test('a stretched instance that hugs, unlike its component, says it is fixed there', async () => {
  const graph = new SceneGraph()
  const button = add(graph, 'COMPONENT', 'Button', {
    ...box(0, 0, 272, 48),
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED'
  })
  const card = add(graph, 'FRAME', 'Card', { ...box(400, 0, 320, 200), layoutMode: 'VERTICAL' })
  const placed = graph.createInstance(button.id, card.id, {
    name: 'Placed',
    primaryAxisSizing: 'HUG',
    layoutAlignSelf: 'STRETCH'
  })
  if (!placed) throw new Error('No instance')
  const { id, instanceOverrides } = placed
  setInstanceOverride(instanceOverrides, id, id, 'primaryAxisSizing', 'HUG')

  // Figma goes by what the instance changes, before what its own record says.
  const changed = symbolOverridesOf(await savedAs(graph, 'Placed')).flatMap(
    ({ stackPrimarySizing }) => stackPrimarySizing ?? []
  )
  expect(changed[0]).toBe('FIXED')
})
