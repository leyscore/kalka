import { describe, expect, test } from 'bun:test'

import { component, stage, words } from '#core-tests/helpers/stage'

import { computeAllLayouts } from '@kalka/core/layout'

import { createComponentSyncScheduler } from '#core/editor/component-sync'

/** The edits are over: components are brought in step then. */
const edited = () => Promise.resolve()

test('an edit goes through every component drawn with the one edited, and undo too', async () => {
  const { editor, id, layer, place } = stage([
    component('Icon', { paddingLeft: 4 }),
    component('Button'),
    component('Toolbar')
  ])
  const { graph } = editor
  const icon = place('Icon', 'Icon in the button', 'Button')
  place('Button', 'Button in the toolbar', 'Toolbar')
  const [button] = graph.getChildren(place('Toolbar', 'Placed').id)
  const paddings = () => [
    icon.paddingLeft,
    ...[layer('Button in the toolbar'), button].flatMap(({ id: each }) =>
      graph.getChildren(each).map(({ paddingLeft }) => paddingLeft)
    )
  ]
  editor.updateNodeWithUndo(id('Button'), { paddingRight: 9 })
  editor.updateNodeWithUndo(id('Icon'), { paddingLeft: 12 })
  await edited()
  expect(paddings()).toEqual([12, 12, 12])
  expect(button.paddingRight).toBe(9)
  for (const [go, padding] of [
    ['undoAction', 4],
    ['redoAction', 12]
  ] as const) {
    editor[go]()
    await edited()
    expect(paddings()).toEqual([padding, padding, padding])
  }
})

test('a layer drawn in a component inside another reaches the instances of the outer one', async () => {
  const { editor, id, layer, place } = stage([
    component('Card', {}, component('Badge', { width: 40, height: 40 }))
  ])
  const { graph } = editor
  const placed = place('Card', 'Placed')
  await edited()
  editor.createShape('RECTANGLE', 0, 0, 10, 10, id('Badge'))
  await edited()
  const [copy] = graph.getChildren(placed.id)
  expect(graph.getChildren(copy.id).map(({ componentId }) => componentId)).toEqual(
    layer('Badge').childIds
  )
  expect(layer('Badge').childIds).toHaveLength(1)
})

describe('what is laid out after an edit', () => {
  /** A button on one page, an instance of it on another, and a third page with neither. */
  function pages() {
    const row = { width: 200, height: 40, layoutMode: 'HORIZONTAL' as const, paddingLeft: 16 }
    const drawn = stage([component('Button', row, words('Label', { text: 'Label' }))])
    const { page, id } = drawn
    const { graph } = drawn.editor
    const instances = graph.addPage('Instances').id
    const [copy] = graph.getChildren(graph.createInstance(id('Button'), instances)?.id ?? '')
    const other = graph.createNode('FRAME', graph.addPage('Other').id, { layoutMode: 'VERTICAL' })

    const laidOut: (string | undefined)[] = []
    const { scheduleComponentSync } = createComponentSyncScheduler(
      () => graph,
      () => undefined,
      (_, scope) => {
        laidOut.push(scope)
        computeAllLayouts(graph, scope)
      }
    )
    const edit = async (layerId: string, change: Parameters<typeof graph.updateNode>[1]) => {
      graph.updateNode(layerId, change)
      scheduleComponentSync(layerId)
      await edited()
    }
    return { ...drawn, graph, page, instances, other, copy, laidOut, scheduleComponentSync, edit }
  }

  test('the page of the component and those of its instances, where they look the same', async () => {
    const { id, layer, page, instances, copy, laidOut, edit } = pages()
    const width = copy.width
    await edit(id('Label'), { text: 'A much longer label', width: 150 })
    expect(laidOut.toSorted()).toEqual([page, instances].toSorted())
    const { x, width: wider } = layer('Label')
    expect(wider).toBeGreaterThan(width)
    expect(copy).toMatchObject({ text: 'A much longer label', x, width: wider })
  })

  test('nothing, when no component was edited', async () => {
    const { other, laidOut, edit } = pages()
    await edit(other.id, { width: 400 })
    expect(laidOut).toEqual([])
  })

  test('nothing, when it is a layout that wrote', async () => {
    const { graph, id, laidOut, scheduleComponentSync } = pages()
    graph.withLayoutMutations(() => {
      graph.updateNode(id('Label'), { width: 120 })
      scheduleComponentSync(id('Label'))
    })
    await edited()
    expect(laidOut).toEqual([])
  })
})
