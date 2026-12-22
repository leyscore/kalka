import { describe, expect, test } from 'bun:test'

import { followed } from '#core-tests/helpers/followed'
import { at, box, component, frame, stage, words } from '#core-tests/helpers/stage'

import { createBreakpoint } from '@kalka/scene-graph'

type Width = 'wide' | 'tablet' | 'phone'

/** A page with two shapes, a card and a frame, at three widths. */
async function setup() {
  const {
    editor,
    page,
    id,
    layer: drawn
  } = stage([
    component('Card', { x: 3000 }, frame('Body', {}, words('Hint', { text: 'Hint' }))),
    frame(
      'Page',
      { width: 1200, height: 900 },
      box('A', at(10, 20, 50, 40)),
      box('B', at(100, 30, 50, 40)),
      frame('Box', at(200, 5, 80, 80))
    )
  ])
  const { graph } = editor
  const wide = drawn('Page')
  editor.convertToSlot(id('Body'))
  graph.createInstance(id('Card'), wide.id, { x: 400 })
  const tablet = createBreakpoint(graph, wide.id, 768, 'Page')
  const phone = createBreakpoint(graph, wide.id, 390, 'Page')
  if (!tablet || !phone) throw new Error('No breakpoints')
  await followed()
  const artboards = { wide, tablet, phone }

  /** Each layer's name and place, with those inside it. */
  const describeLayer = (id: string): string => {
    const node = graph.getNode(id)
    if (!node) return 'gone'
    const inside = node.childIds.map(describeLayer).join(' ')
    const at = node.parentId === page ? '' : `@${node.x},${node.y}`
    return `${node.name}${at}${inside ? `(${inside})` : ''}`
  }
  const names = (id: string): string => describeLayer(id).replaceAll(/@[-\d.]+,[-\d.]+/g, '')
  const layer = (width: Width, name: string) => {
    const found = Array.from(graph.getAllNodes()).find(
      (node) => node.name === name && graph.isDescendant(node.id, artboards[width].id)
    )
    if (!found) throw new Error(`No ${name}`)
    return found.id
  }
  /** What every width shows, which is the same thing. */
  const shown = () => {
    const [first, ...others] = Object.values(artboards).map(({ id }) => describeLayer(id))
    for (const other of others) expect(other).toBe(first)
    return names(wide.id)
  }
  /** Does an edit, then undoes and redoes it twice; every width follows each time. */
  const check = async (edit: () => void, expected: string) => {
    const before = [shown(), describeLayer(wide.id)]
    edit()
    await followed()
    expect(shown()).toBe(expected)
    const after = describeLayer(wide.id)
    for (const _ of [1, 2]) {
      editor.undoAction()
      await followed()
      expect([shown(), describeLayer(wide.id)]).toEqual(before)
      editor.redoAction()
      await followed()
      expect(shown()).toBe(expected)
      expect(describeLayer(wide.id)).toBe(after)
    }
  }
  return { editor, graph, artboards, layer, shown, check }
}

describe.each(['wide', 'tablet', 'phone'] as const)(
  'the layers of a page, changed on %s',
  (width) => {
    test('group into one, at every width', async () => {
      const { editor, layer, check } = await setup()
      const group = () => {
        editor.select([layer(width, 'A'), layer(width, 'B')])
        editor.groupSelected()
      }
      await check(group, 'Page(Group 1(A B) Box Card(Body(Hint)))')
    })

    test('wrap in auto layout once, and go back where they were', async () => {
      const { editor, layer, check } = await setup()
      const wrap = () => {
        editor.select([layer(width, 'A'), layer(width, 'B')])
        editor.wrapInAutoLayout()
      }
      await check(wrap, 'Page(Frame(A B) Box Card(Body(Hint)))')
    })

    test('are added, duplicated and deleted once', async () => {
      const { editor, artboards, layer, check } = await setup()
      await check(() => {
        editor.createShape('ELLIPSE', 0, 0, 10, 10, artboards[width].id)
      }, 'Page(A B Box Card(Body(Hint)) Ellipse 1)')
      await check(() => {
        editor.select([layer(width, 'B')])
        editor.deleteSelected()
      }, 'Page(A Box Card(Body(Hint)) Ellipse 1)')
    })

    test.each(['wide', 'tablet', 'phone'] as const)(
      'move to %s without a double',
      async (target) => {
        const { editor, artboards, layer, check } = await setup()
        await check(() => {
          editor.reorderChildWithUndo(layer(width, 'A'), layer(target, 'Box'), 0)
        }, 'Page(B Box(A) Card(Body(Hint)))')
        await check(() => {
          editor.reorderChildWithUndo(layer(width, 'Hint'), artboards[target].id, 0)
        }, 'Page(Hint B Box(A) Card(Body))')
      }
    )

    test('leave every width when moved out', async () => {
      const { editor, graph, layer, shown } = await setup()
      const moved = layer(width, 'A')
      editor.reorderChildWithUndo(moved, editor.state.currentPageId, 0)
      await followed()
      expect(shown()).toBe('Page(B Box Card(Body(Hint)))')
      expect(graph.getNode(moved)?.responsiveSource ?? null).toBeNull()
    })
  }
)

describe('a page at several widths', () => {
  test('refuses a layer in its own copy, which would lose both', async () => {
    const { editor, layer, shown } = await setup()
    const before = shown()
    editor.reorderChildWithUndo(layer('wide', 'Box'), layer('phone', 'Box'), 0)
    editor.reorderChildWithUndo(layer('phone', 'Box'), layer('wide', 'Box'), 0)
    await followed()
    expect(shown()).toBe(before)
  })

  test('takes a slot over at narrower widths too, so the component fills none of them', async () => {
    const { editor, graph, layer, shown } = await setup()
    editor.updateNodeWithUndo(layer('wide', 'Hint'), { text: 'Mine' }, 'Text')
    await followed()
    const main = Array.from(graph.getAllNodes()).find(({ type }) => type === 'COMPONENT')
    graph.createNode('RECTANGLE', main?.childIds[0] ?? '', { name: 'Badge' })
    await followed()
    shown()
  })

  test('keeps on the phone what an instance changed, when the component changes', async () => {
    const { editor, id } = stage([
      component('Button', {}, words('Label', { text: 'Buy' })),
      frame('Shop', { width: 1200, height: 900 })
    ])
    const { graph } = editor
    const instance = graph.createInstance(id('Button'), id('Shop'))
    const phone = createBreakpoint(graph, id('Shop'), 390, 'Phone')
    await followed()
    editor.updateNodeWithUndo(instance?.childIds[0] ?? '', { text: 'Order' }, 'Text')
    await followed()
    graph.updateNode(id('Label'), { text: 'Pay' })
    await followed()
    const [copy] = graph.getChildren(phone?.id ?? '')
    expect(graph.getNode(copy.childIds[0])?.text).toBe('Order')
  })
})
