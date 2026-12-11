import { describe, expect, test } from 'bun:test'

import {
  breakpointsOf,
  counterpartIn,
  createBreakpoint,
  fitBreakpoint,
  propagateResponsiveChange,
  reconcileBreakpoints,
  resetResponsiveOverrides,
  responsiveOverrides,
  SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

function page() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const desktop = graph.createNode('FRAME', pageId, {
    name: 'Desktop',
    width: 1440,
    height: 900,
    layoutMode: 'HORIZONTAL',
    itemSpacing: 40
  })
  const title = graph.createNode('TEXT', desktop.id, { name: 'Title', text: 'Hi', fontSize: 76 })
  const card = graph.createNode('FRAME', desktop.id, { name: 'Card', width: 400, height: 300 })
  return { graph, desktop, title, card }
}

/** Updates a layer and passes the change one breakpoint on, as the editor's sync does. */
function edit(graph: SceneGraph, id: string, changes: Partial<SceneNode>) {
  const node = graph.getNode(id)
  if (!node) throw new Error('No node')
  const previous = Object.fromEntries(
    Object.keys(changes).map((key) => [key, Reflect.get(node, key)])
  )
  graph.updateNode(id, changes)
  propagateResponsiveChange(graph, id, changes, previous)
}

describe('breakpoints', () => {
  test('a change ends on a parent cycle in bad data', () => {
    const { graph, desktop, title } = page()
    // Nothing in the graph's API makes a cycle; a damaged file can.
    const loose = graph.getNode(desktop.id)
    if (!loose) throw new Error('No desktop')
    loose.parentId = title.id
    edit(graph, title.id, { text: 'Changed' })
    expect(graph.getNode(title.id)?.text).toBe('Changed')
  })

  test('a breakpoint is a linked copy at its width, after the primary', () => {
    const { graph, desktop, title } = page()
    const tablet = createBreakpoint(graph, desktop.id, 810, 'Tablet')
    const phone = createBreakpoint(graph, desktop.id, 390, 'Phone')
    expect(breakpointsOf(graph, desktop.id).map((b) => [b.root.name, b.width])).toEqual([
      ['Tablet', 810],
      ['Phone', 390]
    ])
    expect(tablet?.x).toBe(desktop.x + 1440 + 120)
    const phoneTitle = phone && counterpartIn(graph, title, phone)
    expect(phoneTitle?.responsiveSource).toBe(title.id)
    expect(phoneTitle?.fontSize).toBe(76)
    expect(phone && responsiveOverrides(graph, phone)).toEqual([])
  })

  test('a change passes to narrower breakpoints until one has its own value', () => {
    const { graph, desktop, title } = page()
    const tablet = createBreakpoint(graph, desktop.id, 810, 'Tablet')
    const phone = createBreakpoint(graph, desktop.id, 390, 'Phone')
    if (!tablet || !phone) throw new Error('No breakpoints')
    const tabletTitle = counterpartIn(graph, title, tablet)
    const phoneTitle = counterpartIn(graph, title, phone)
    if (!tabletTitle || !phoneTitle) throw new Error('No copies')

    edit(graph, phoneTitle.id, { fontSize: 40 })
    expect(responsiveOverrides(graph, phoneTitle)).toEqual(['fontSize'])

    edit(graph, title.id, { fontSize: 88 })
    // The tablet followed; passing its change on, the phone keeps its own size.
    propagateResponsiveChange(graph, tabletTitle.id, { fontSize: 88 }, { fontSize: 76 })
    expect(graph.getNode(tabletTitle.id)?.fontSize).toBe(88)
    expect(graph.getNode(phoneTitle.id)?.fontSize).toBe(40)

    resetResponsiveOverrides(graph, phoneTitle.id)
    expect(graph.getNode(phoneTitle.id)?.fontSize).toBe(88)
  })

  test('sizes that layout sets are not values of a breakpoint’s own', () => {
    const { graph, desktop, card } = page()
    graph.updateNode(card.id, { layoutGrow: 1 })
    const phone = createBreakpoint(graph, desktop.id, 390, 'Phone')
    const phoneCard = phone && counterpartIn(graph, card, phone)
    if (!phoneCard) throw new Error('No copy')
    graph.updateNode(phoneCard.id, { width: 120, x: 7 })
    expect(responsiveOverrides(graph, phoneCard)).toEqual([])
  })

  test('the structure stays the primary’s: added, removed and moved layers follow', () => {
    const { graph, desktop, card } = page()
    const phone = createBreakpoint(graph, desktop.id, 390, 'Phone')
    if (!phone) throw new Error('No breakpoint')

    const badge = graph.createNode('FRAME', desktop.id, { name: 'Badge' })
    graph.deleteNode(card.id)
    graph.reorderChild(badge.id, desktop.id, 0)
    reconcileBreakpoints(graph, desktop.id)
    expect(graph.getChildren(phone.id).map((node) => node.name)).toEqual(['Badge', 'Title'])

    // A layer drawn in the breakpoint joins the primary.
    graph.createNode('TEXT', phone.id, { name: 'Note', text: 'Mobile only' })
    reconcileBreakpoints(graph, desktop.id)
    expect(graph.getChildren(desktop.id).map((node) => node.name)).toEqual([
      'Badge',
      'Title',
      'Note'
    ])
    const note = graph.getChildren(phone.id).find((node) => node.name === 'Note')
    expect(note?.responsiveSource).toBe(graph.getChildren(desktop.id)[2]?.id)
  })
})

describe('fitting a breakpoint to its width', () => {
  function landing() {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const desktop = graph.createNode('FRAME', pageId, {
      name: 'Desktop',
      width: 1440,
      height: 1200,
      layoutMode: 'VERTICAL',
      itemSpacing: 56,
      paddingTop: 72,
      paddingRight: 96,
      paddingBottom: 96,
      paddingLeft: 96
    })
    const title = graph.createNode('TEXT', desktop.id, {
      name: 'Title',
      text: 'Learn by doing',
      fontSize: 92,
      lineHeight: 87.4,
      lineHeightUnit: 'PIXELS',
      width: 598,
      textAutoResize: 'WIDTH_AND_HEIGHT'
    })
    const strip = graph.createNode('FRAME', desktop.id, {
      name: 'Strip',
      width: 1248,
      height: 72,
      layoutMode: 'HORIZONTAL'
    })
    const row = graph.createNode('FRAME', desktop.id, {
      name: 'Cards',
      width: 1248,
      height: 476,
      layoutMode: 'HORIZONTAL',
      itemSpacing: 24
    })
    const cards = [1, 2, 3].map((index) =>
      graph.createNode('FRAME', row.id, { name: `Card ${index}`, width: 400, height: 440 })
    )
    return { graph, desktop, title, strip, row, cards }
  }

  function fitted(width: number, name: string) {
    const document = landing()
    const tablet = createBreakpoint(document.graph, document.desktop.id, 810, 'Tablet')
    if (tablet) fitBreakpoint(document.graph, tablet.id)
    const artboard =
      width === 810 ? tablet : createBreakpoint(document.graph, document.desktop.id, width, name)
    if (!artboard) throw new Error('No breakpoint')
    if (artboard !== tablet) fitBreakpoint(document.graph, artboard.id)
    const copy = (node: SceneNode) => {
      const found = counterpartIn(document.graph, node, artboard)
      if (!found) throw new Error(`No copy of ${node.name}`)
      return found
    }
    return { ...document, artboard, copy }
  }

  test('a tablet shrinks the padding and headings and lays the cards in two columns', () => {
    const { graph, artboard, title, strip, row, cards, copy } = fitted(810, 'Tablet')
    expect([artboard.paddingTop, artboard.paddingLeft]).toEqual([41, 54])
    expect(copy(title).fontSize).toBe(69)
    expect(copy(title).lineHeight).toBeCloseTo(65.55)
    // Wider than the column, the strip fills it.
    expect(copy(strip).layoutAlignSelf).toBe('STRETCH')
    expect(copy(row)).toMatchObject({
      layoutAlignSelf: 'STRETCH',
      layoutWrap: 'WRAP',
      counterAxisSpacing: 24,
      counterAxisSizing: 'HUG'
    })
    // 702 px across: two columns of 339 px and the gap.
    expect(cards.map((card) => [copy(card).layoutGrow, copy(card).minWidth])).toEqual([
      [1, 339],
      [1, 339],
      [1, 339]
    ])
    expect(responsiveOverrides(graph, copy(row))).toContain('layoutWrap')
  })

  test('a phone stacks the cards and wraps a heading too wide for it', () => {
    const { artboard, title, cards, copy } = fitted(390, 'Phone')
    expect([artboard.paddingTop, artboard.paddingLeft]).toEqual([20, 26])
    expect(copy(title).fontSize).toBe(48)
    expect(copy(cards[0]).minWidth).toBe(338)
  })

  test('a design that already fits is left to follow the wider one', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const desktop = graph.createNode('FRAME', pageId, {
      width: 1440,
      height: 900,
      layoutMode: 'VERTICAL'
    })
    const text = graph.createNode('TEXT', desktop.id, { text: 'Hi', fontSize: 16, width: 20 })
    const tablet = createBreakpoint(graph, desktop.id, 810, 'Tablet')
    if (!tablet) throw new Error('No breakpoint')
    fitBreakpoint(graph, tablet.id)
    const copy = counterpartIn(graph, text, tablet)
    expect(copy && responsiveOverrides(graph, copy)).toEqual([])
  })

  const fill = {
    type: 'SOLID',
    color: { r: 1, g: 1, b: 1, a: 1 },
    opacity: 1,
    visible: true
  } as const

  test('a scene placed freely keeps its layers where they are', () => {
    const { graph, desktop } = landing()
    const scene = graph.createNode('FRAME', desktop.id, { width: 600, height: 240, fills: [fill] })
    const word = graph.createNode('TEXT', scene.id, { text: 'Big', fontSize: 92, x: 400 })
    const tablet = createBreakpoint(graph, desktop.id, 810, 'Tablet')
    if (!tablet) throw new Error('No breakpoint')
    fitBreakpoint(graph, tablet.id)
    const copy = counterpartIn(graph, word, tablet)
    expect(copy && [copy.fontSize, copy.x]).toEqual([92, 400])
  })

  test('a lockup scales as a whole with the heading it frames', () => {
    const { graph, desktop } = landing()
    const lockup = graph.createNode('FRAME', desktop.id, { width: 268, height: 92 })
    const word = graph.createNode('TEXT', lockup.id, {
      text: 'doing.',
      fontSize: 92,
      x: 8,
      width: 252,
      height: 88
    })
    // The selection's corner handle overlaps the word, as a lockup's marks do.
    const handle = graph.createNode('FRAME', lockup.id, { width: 14, height: 14, x: 256, y: 80 })
    const tablet = createBreakpoint(graph, desktop.id, 810, 'Tablet')
    if (!tablet) throw new Error('No breakpoint')
    fitBreakpoint(graph, tablet.id)
    const copy = (node: SceneNode) => counterpartIn(graph, node, tablet)
    expect(copy(word)?.fontSize).toBe(69)
    expect(copy(lockup)?.width).toBe(201)
    expect([copy(handle)?.x, copy(handle)?.y, copy(handle)?.width]).toEqual([192, 60, 10.5])
  })

  test('blocks placed one under another, as an imported page has them, become a column', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const desktop = graph.createNode('FRAME', pageId, { width: 1440, height: 900 })
    const blocks = [0, 1].map((index) =>
      graph.createNode('FRAME', desktop.id, {
        x: 120,
        y: 80 + index * 400,
        width: 1200,
        height: 360
      })
    )
    const glow = graph.createNode('FRAME', desktop.id, {
      x: 900,
      y: 0,
      width: 600,
      height: 600,
      layoutPositioning: 'ABSOLUTE',
      fills: [fill]
    })
    const tablet = createBreakpoint(graph, desktop.id, 810, 'Tablet')
    if (!tablet) throw new Error('No breakpoint')
    fitBreakpoint(graph, tablet.id)
    expect(tablet).toMatchObject({
      layoutMode: 'VERTICAL',
      itemSpacing: 40,
      paddingTop: 45,
      paddingLeft: 68,
      paddingRight: 68,
      primaryAxisSizing: 'HUG'
    })
    expect(blocks.map((block) => counterpartIn(graph, block, tablet)?.layoutAlignSelf)).toEqual([
      'STRETCH',
      'STRETCH'
    ])
    expect(counterpartIn(graph, glow, tablet)?.x).toBe(900)
  })

  test('links placed in a line become a row that wraps', () => {
    const { graph, desktop } = landing()
    const menu = graph.createNode('FRAME', desktop.id, { width: 1248, height: 44 })
    for (const x of [0, 300, 600, 900])
      graph.createNode('FRAME', menu.id, { x, y: 0, width: 280, height: 44 })
    const phone = createBreakpoint(graph, desktop.id, 390, 'Phone')
    if (!phone) throw new Error('No breakpoint')
    fitBreakpoint(graph, phone.id)
    expect(counterpartIn(graph, menu, phone)).toMatchObject({
      layoutMode: 'HORIZONTAL',
      layoutWrap: 'WRAP',
      itemSpacing: 20,
      counterAxisSizing: 'HUG'
    })
  })

  test('layers placed in a grid become a row whose lines wrap', () => {
    const { graph, desktop } = landing()
    const grid = graph.createNode('FRAME', desktop.id, { width: 1248, height: 172 })
    for (const [x, y] of [
      [0, 0],
      [642, 0],
      [0, 98],
      [642, 98]
    ])
      graph.createNode('FRAME', grid.id, { x, y, width: 606, height: 74 })
    const phone = createBreakpoint(graph, desktop.id, 390, 'Phone')
    if (!phone) throw new Error('No breakpoint')
    fitBreakpoint(graph, phone.id)
    expect(counterpartIn(graph, grid, phone)).toMatchObject({
      layoutMode: 'HORIZONTAL',
      layoutWrap: 'WRAP',
      itemSpacing: 36,
      counterAxisSpacing: 24
    })
  })
})

test('a breakpoint takes no click outside its box, as a viewport shows nothing past its width', () => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const desktop = graph.createNode('FRAME', pageId, { width: 1440, height: 400 })
  graph.createNode('RECTANGLE', desktop.id, {
    name: 'Wide',
    width: 1300,
    height: 100,
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  const tablet = createBreakpoint(graph, desktop.id, 810, 'Tablet')
  if (!tablet) throw new Error('No breakpoint')
  expect(graph.hitTest(tablet.x + 1000, tablet.y + 50, tablet.id)).toBeNull()
  expect(graph.hitTest(tablet.x + 500, tablet.y + 50, tablet.id)?.name).toBe('Wide')
  // The primary does not clip, as before.
  expect(graph.hitTest(desktop.x + 1300 - 1, 50, desktop.id)?.name).toBe('Wide')
})
