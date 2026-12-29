import { describe, expect, test } from 'bun:test'

import { followed } from '#core-tests/helpers/followed'
import {
  at,
  box,
  component,
  doAndUndo,
  frame,
  group,
  section,
  stage,
  type Drawing
} from '#core-tests/helpers/stage'

import { createEditor } from '@kalka/core/editor'
import { createBreakpoint } from '@kalka/scene-graph'

describe('reorderChildWithUndo', () => {
  // Figma: a layer dragged out of a frame in the layers panel stays where it was on the canvas.
  test('keeps a layer in place on the canvas when it changes parent', () => {
    const editor = createEditor()
    const page = editor.state.currentPageId
    const outer = editor.graph.createNode('FRAME', page, {
      x: 100,
      y: 100,
      width: 400,
      height: 400
    })
    const inner = editor.graph.createNode('FRAME', outer.id, {
      x: 50,
      y: 60,
      width: 200,
      height: 200
    })
    const rect = editor.graph.createNode('RECTANGLE', inner.id, { x: 40, y: 30 })
    const sibling = editor.graph.createNode('RECTANGLE', page, { x: 900 })

    editor.reorderChildWithUndo(rect.id, page, 0)
    expect(editor.graph.getNode(rect.id)?.parentId).toBe(page)
    expect(editor.graph.getAbsolutePosition(rect.id)).toEqual({ x: 190, y: 190 })
    expect(editor.graph.getChildren(page).map((node) => node.id)).toEqual([
      rect.id,
      outer.id,
      sibling.id
    ])

    editor.undoAction()
    expect(editor.graph.getNode(rect.id)?.parentId).toBe(inner.id)
    expect(editor.graph.getNode(rect.id)).toMatchObject({ x: 40, y: 30 })

    editor.redoAction()
    expect(editor.graph.getAbsolutePosition(rect.id)).toEqual({ x: 190, y: 190 })

    editor.reorderChildWithUndo(rect.id, inner.id, 0)
    expect(editor.graph.getNode(rect.id)).toMatchObject({ parentId: inner.id, x: 40, y: 30 })
  })

  // Dragging the card into the button in the layers panel would put the button inside itself.
  test('refuses to put a component inside itself through its instances', async () => {
    const editor = createEditor()
    const { graph } = editor
    const page = editor.state.currentPageId
    const button = graph.createNode('COMPONENT', page, { name: 'Button', width: 100, height: 40 })
    const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 300, height: 200 })
    const list = graph.createNode('FRAME', page, { name: 'List', width: 300, height: 200 })
    graph.createInstance(button.id, card.id)
    graph.createInstance(card.id, list.id)

    editor.reorderChildWithUndo(card.id, button.id, 0)
    editor.reorderChildWithUndo(list.id, button.id, 0)
    await Bun.sleep(0)
    expect(graph.getNode(button.id)?.childIds).toEqual([])
    expect(graph.getNode(page)?.childIds).toEqual([button.id, card.id, list.id])
    expect(editor.undo.canUndo).toBe(false)
  })

  test('keeps sections on the page or in another section', () => {
    const editor = createEditor()
    const { graph } = editor
    const page = editor.state.currentPageId
    const section = graph.createNode('SECTION', page, { width: 300, height: 200 })
    const frame = graph.createNode('FRAME', page, { width: 300, height: 200 })
    const outer = graph.createNode('SECTION', page, { width: 600, height: 600 })

    editor.reorderChildWithUndo(section.id, frame.id, 0)
    expect(graph.getNode(section.id)?.parentId).toBe(page)
    editor.reorderChildWithUndo(section.id, outer.id, 0)
    expect(graph.getNode(section.id)?.parentId).toBe(outer.id)
  })
})

test('a layer dropped where it cannot go stays where it was', () => {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const component = graph.createNode('COMPONENT', page, { layoutMode: 'VERTICAL' }).id
  const instance = graph.createInstance(component, page)?.id ?? ''
  const section = graph.createNode('SECTION', page).id
  const before = [...(graph.getNode(page)?.childIds ?? [])]

  editor.reorderChildWithUndo(instance, component, 0)
  editor.reorderInAutoLayout(instance, component, 0)
  editor.reorderChildWithUndo(section, component, 0)
  expect(graph.getNode(component)?.childIds).toEqual([])
  expect(graph.getNode(page)?.childIds).toEqual(before)
  expect(editor.undo.canUndo).toBe(false)
})

describe('reorderChildrenWithUndo', () => {
  /** A stage that tells where layers are: in the tree, in their parent, and on the canvas. */
  function layers(...drawings: Drawing[]) {
    const drawn = stage(drawings)
    const { editor, id, layer, stack } = drawn
    return {
      ...drawn,
      /** Moves layers to the gap before the child of `parent` at `gap`. */
      move: (names: string[], parent: string | null, gap: number) =>
        editor.reorderChildrenWithUndo(names.map(id), parent ? id(parent) : drawn.page, gap),
      places: (...names: string[]) =>
        names.map((name) => {
          const { x, y, rotation, flipX, flipY } = layer(name)
          return { name, x, y, rotation, flipX, flipY }
        }),
      onCanvas: (...names: string[]) =>
        names.map((name) => editor.graph.getAbsolutePosition(id(name))),
      /** Expects that nothing happened, which undo would show too. */
      expectUntouched: (before: ReturnType<typeof stack>) => {
        expect(stack()).toEqual(before)
        expect(editor.undo.canUndo).toBe(false)
      }
    }
  }

  test('gathers layers from several parents in tree order, as one undo step', () => {
    const deep = ['V1', 'V2', 'V3', 'V4', 'V5']
    const near = ['V6', 'V7', 'V8', 'V9']
    const all = [...deep, ...near]
    const { editor, id, stack, select, selected, move, places, onCanvas } = layers(
      frame(
        'Desktop',
        at(100, 50, 800, 600),
        frame(
          'drawing',
          at(30, 40, 300, 300),
          frame('group', at(7, 9, 200, 200), ...deep.map((name, i) => box(name, at(i * 11, i * 5))))
        ),
        ...near.map((name, i) => box(name, at(400 + i * 13, i * 3)))
      )
    )
    const mixed = ['V7', 'V3', 'V9', 'V1', 'V6', 'V5', 'V2', 'V8', 'V4']
    select(...mixed)
    const before = onCanvas(...all)

    const { tree } = doAndUndo(
      editor,
      () => ({ tree: stack(), places: places(...all) }),
      () => move(mixed, 'Desktop', editor.graph.getChildren(id('Desktop')).length)
    )
    expect(tree).toEqual([['Desktop', [['drawing', ['group']], ...all]]])
    expect(onCanvas(...all)).toEqual(before)
    expect(selected()).toEqual(mixed)
    editor.undoAction()
    expect(editor.undo.canUndo).toBe(false)
  })

  test.each([
    { from: 'ABC', moved: 'A', gap: 2, to: 'BAC' },
    { from: 'ABC', moved: 'C', gap: 0, to: 'CAB' },
    { from: 'ABx', moved: 'AB', gap: 3, to: 'xAB' },
    { from: 'AxBy', moved: 'BA', gap: 3, to: 'xABy' },
    { from: 'AxBy', moved: 'AB', gap: 0, to: 'ABxy' },
    { from: 'xAyB', moved: 'AB', gap: 2, to: 'xABy' },
    { from: 'xAyB', moved: 'AB', gap: 0, to: 'ABxy' }
  ])('puts $moved of $from in gap $gap, for $to', ({ from, moved, gap, to }) => {
    const { editor, stack, move } = layers(...Array.from(from, (name) => box(name)))
    doAndUndo(editor, stack, () => move([...moved], null, gap))
    expect(stack().join('')).toBe(to)
  })

  test('adds no undo step for layers that are in the gap already', () => {
    const { stack, move, expectUntouched } = layers(box('A'), box('B'), box('C'))
    const before = stack()
    for (const gap of [0, 1, 2]) move(['A', 'B'], null, gap)
    expectUntouched(before)
  })

  test('takes a layer along inside a moved one, however deep', () => {
    const { stack, move } = layers(
      frame('Card', {}, frame('Body', {}, box('Photo'))),
      box('Loose'),
      frame('Target')
    )
    move(['Photo', 'Loose', 'Card'], 'Target', 0)
    expect(stack()).toEqual([['Target', [['Card', [['Body', ['Photo']]]], 'Loose']]])
  })

  test('keeps the places of layers that leave an auto layout, a group or a turned frame', () => {
    const { editor, stack, move, places, onCanvas } = layers(
      frame(
        'List',
        { ...at(100, 100, 200, 300), layoutMode: 'VERTICAL', itemSpacing: 10 },
        box('A', at(0, 0, 50, 40)),
        box('B', at(0, 50, 50, 40)),
        box('Rest', at(0, 100, 50, 40))
      ),
      group('Group', at(500, 100, 100, 100), box('C', at(5, 6, 20, 20))),
      frame('Turned', { ...at(700, 100, 100, 100), rotation: 90 }, box('D', at(5, 6, 20, 20)))
    )
    const names = ['A', 'B', 'C', 'D']
    const drop = () => move(names, null, 3)
    const before = onCanvas('A', 'B', 'C')
    const seen = () => ({ tree: stack(), places: places(...names) })
    const { tree } = doAndUndo(editor, seen, drop)
    expect(tree).toEqual([['List', ['Rest']], 'Group', 'Turned', ...names])
    expect(onCanvas('A', 'B', 'C')).toEqual(before)
    expect(places('D')).toMatchObject([{ rotation: 90 }])
  })

  test('moves nothing when one of the layers may not go there', () => {
    const { id, stack, move, expectUntouched } = layers(
      box('Loose'),
      section('Section'),
      frame('Frame'),
      component('Component')
    )
    const before = stack()
    move(['Loose', 'Section'], 'Frame', 0)
    move(['Loose', 'Component'], 'Component', 0)
    move(['Loose', 'Frame'], 'Frame', 0)
    move(['Loose', id('nobody')], 'nobody', 0)
    expectUntouched(before)
  })

  test('moves nothing into or out of the locked part of an instance', () => {
    const { editor, page, layer, place, stack, expectUntouched } = layers(
      component('Card', {}, frame('Body', {}, box('Photo'))),
      box('Loose')
    )
    const placed = place('Card', 'Placed')
    const [body] = editor.graph.getChildren(placed.id)
    const [photo] = editor.graph.getChildren(body.id)
    const before = stack()
    const loose = layer('Loose').id
    editor.reorderChildrenWithUndo([loose], body.id, 0)
    editor.reorderChildrenWithUndo([loose, photo.id], page, 0)
    expectUntouched(before)
  })

  test('puts layers in the slot of an instance, which keeps them', async () => {
    const { editor, id, place, stack } = layers(
      component('Card', {}, frame('Body', {}, box('Photo'))),
      box('A'),
      box('B')
    )
    editor.convertToSlot(id('Body'))
    const placed = place('Card', 'Placed')
    await followed()
    const [body] = editor.graph.getChildren(placed.id)
    const before = stack()
    editor.reorderChildrenWithUndo([id('B'), id('A')], body.id, 1)
    await followed()
    expect(stack(placed.id)).toEqual([['Body', ['Photo', 'A', 'B']]])
    editor.undoAction()
    await followed()
    expect(stack()).toEqual(before)
    editor.redoAction()
    await followed()
    expect(stack(placed.id)).toEqual([['Body', ['Photo', 'A', 'B']]])
  })

  test('moves layers at every width of a page', async () => {
    const { editor, id, stack, move } = layers(
      frame(
        'Page',
        at(0, 0, 1200, 900),
        box('A', at(10, 20)),
        box('B', at(30, 20)),
        frame('Box', at(200, 5, 80, 80)),
        box('C', at(50, 20))
      )
    )
    const phone = createBreakpoint(editor.graph, id('Page'), 390, 'Page')
    await followed()
    const both = () => [stack(id('Page')), stack(phone?.id)]
    const before = both()
    move(['C', 'A', 'B'], 'Box', 0)
    await followed()
    const after = both()
    expect(after).toEqual([[['Box', ['A', 'B', 'C']]], [['Box', ['A', 'B', 'C']]]])
    editor.undoAction()
    await followed()
    expect(both()).toEqual(before)
    editor.redoAction()
    await followed()
    expect(both()).toEqual(after)
  })
})
