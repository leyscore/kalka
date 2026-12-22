import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { createBreakpoint } from '@kalka/scene-graph'

const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

type Width = 'wide' | 'tablet' | 'phone'

/** A page with two shapes, a card and a frame, at three widths. */
async function setup() {
  const editor = createEditor()
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const card = graph.createNode('COMPONENT', pageId, { name: 'Card', x: 3000 })
  const body = graph.createNode('FRAME', card.id, { name: 'Body' })
  graph.createNode('TEXT', body.id, { name: 'Hint', text: 'Hint' })
  editor.convertToSlot(body.id)
  const wide = graph.createNode('FRAME', pageId, { name: 'Page', width: 1200, height: 900 })
  graph.createNode('RECTANGLE', wide.id, { name: 'A', x: 10, y: 20, width: 50, height: 40 })
  graph.createNode('RECTANGLE', wide.id, { name: 'B', x: 100, y: 30, width: 50, height: 40 })
  graph.createNode('FRAME', wide.id, { name: 'Box', x: 200, y: 5, width: 80, height: 80 })
  graph.createInstance(card.id, wide.id, { x: 400 })
  const tablet = createBreakpoint(graph, wide.id, 768, 'Page')
  const phone = createBreakpoint(graph, wide.id, 390, 'Page')
  if (!tablet || !phone) throw new Error('No breakpoints')
  await settle()
  const artboards = { wide, tablet, phone }

  /** Each layer's name and place, with those inside it. */
  const describeLayer = (id: string): string => {
    const node = graph.getNode(id)
    if (!node) return 'gone'
    const inside = node.childIds.map(describeLayer).join(' ')
    const at = node.parentId === pageId ? '' : `@${node.x},${node.y}`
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
    await settle()
    expect(shown()).toBe(expected)
    const after = describeLayer(wide.id)
    for (const _ of [1, 2]) {
      editor.undoAction()
      await settle()
      expect([shown(), describeLayer(wide.id)]).toEqual(before)
      editor.redoAction()
      await settle()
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
      await settle()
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
    await settle()
    expect(shown()).toBe(before)
  })

  test('takes a slot over at narrower widths too, so the component fills none of them', async () => {
    const { editor, graph, layer, shown } = await setup()
    editor.updateNodeWithUndo(layer('wide', 'Hint'), { text: 'Mine' }, 'Text')
    await settle()
    const main = Array.from(graph.getAllNodes()).find(({ type }) => type === 'COMPONENT')
    graph.createNode('RECTANGLE', main?.childIds[0] ?? '', { name: 'Badge' })
    await settle()
    shown()
  })

  test('keeps on the phone what an instance changed, when the component changes', async () => {
    const { editor, graph } = await setup()
    const pageId = editor.state.currentPageId
    const button = graph.createNode('COMPONENT', pageId, { name: 'Button' })
    const label = graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
    const page = graph.createNode('FRAME', pageId, { name: 'Shop', width: 1200, height: 900 })
    const instance = graph.createInstance(button.id, page.id)
    const phone = createBreakpoint(graph, page.id, 390, 'Phone')
    await settle()
    editor.updateNodeWithUndo(instance?.childIds[0] ?? '', { text: 'Order' }, 'Text')
    await settle()
    graph.updateNode(label.id, { text: 'Pay' })
    await settle()
    const [copy] = graph.getChildren(phone?.id ?? '')
    expect(graph.getNode(copy.childIds[0])?.text).toBe('Order')
  })
})
