import { expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import {
  recordInstanceOverride,
  rescaleNodeTree,
  SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { named, reopen } from './reopen'

type Settings = Partial<SceneNode>

const FRAME: Settings = {
  minWidth: 20,
  maxWidth: 900,
  minHeight: 21,
  maxHeight: 901,
  layoutMode: 'VERTICAL',
  layoutDirection: 'RTL',
  itemReverseZIndex: true,
  strokesIncludedInLayout: true,
  overflowDirection: 'VERTICAL',
  scrollBehavior: 'FIXED',
  htmlTag: 'nav',
  htmlClasses: ['menu'],
  strokeMiterLimit: 9,
  reactions: [
    { trigger: { type: 'ON_CLICK', delay: 0, keyCodes: [] }, actions: [{ type: 'BACK' }] }
  ]
}

const GRID: Settings = {
  gridTemplateColumns: [
    { sizing: 'FR', value: 2 },
    { sizing: 'FIXED', value: 40 }
  ],
  gridTemplateRows: [{ sizing: 'FIXED', value: 44 }],
  gridColumnGap: 6,
  gridRowGap: 5
}

const TEXT: Settings = {
  textDirection: 'RTL',
  lineHeight: 33,
  paragraphSpacing: 8,
  paragraphIndent: 9,
  listSpacing: 4,
  textDecoration: 'UNDERLINE',
  textDecorationStyle: 'WAVY',
  textDecorationThickness: 3,
  textUnderlineOffset: 4,
  textDecorationSkipInk: false,
  leadingTrim: 'CAP_HEIGHT',
  textTruncation: 'ENDING',
  maxLines: 2,
  minWidth: 12,
  maxWidth: 700
}

function fieldsOf(settings: Settings): (keyof SceneNode)[] {
  return Object.keys(settings) as (keyof SceneNode)[]
}

function settingsOf(node: SceneNode, settings: Settings): Settings {
  return structuredClone(Object.fromEntries(fieldsOf(settings).map((key) => [key, node[key]])))
}

/** A component with the layer the settings are for, which has a layer of its own. */
function cardWith(settings: Settings) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 200, height: 100 })
  const layer = graph.createNode(settings === TEXT ? 'TEXT' : 'FRAME', card.id, {
    name: 'Layer',
    text: 'Hello',
    width: 100,
    height: 60,
    layoutMode: settings === GRID ? 'GRID' : 'HORIZONTAL'
  })
  if (settings !== TEXT) graph.createNode('RECTANGLE', layer.id, { name: 'Inside', width: 10 })
  return { graph, page, card, layer }
}

function layerIn(graph: SceneGraph, type: 'INSTANCE' | 'COMPONENT'): SceneNode {
  return expectDefined(graph.getChildren(named(graph, 'Card', type).id).at(0))
}

for (const [name, settings] of Object.entries({ frame: FRAME, grid: GRID, text: TEXT }))
  for (const scale of [1, 2]) {
    test(`a ${name} keeps what an instance at ${scale}× sets on it in a .fig`, async () => {
      const { graph, page, card, layer } = cardWith(settings)
      const before = settingsOf(layer, settings)
      const instance = expectDefined(graph.createInstance(card.id, page))
      if (scale !== 1) rescaleNodeTree(graph, instance.id, scale)
      const [changed] = graph.getChildren(instance.id)
      graph.updateNode(changed.id, settings)
      recordInstanceOverride(graph, changed.id, fieldsOf(settings))

      const once = await reopen(graph)
      expect(settingsOf(layerIn(once, 'INSTANCE'), settings)).toEqual(settings)
      expect(settingsOf(layerIn(once, 'COMPONENT'), settings)).toEqual(before)
      expect(settingsOf(layerIn(await reopen(once), 'INSTANCE'), settings)).toEqual(settings)
    })

    test(`a ${name} keeps what an instance at ${scale}× takes off it in a .fig`, async () => {
      const { graph, page, card, layer } = cardWith(settings)
      const plain = settingsOf(layer, settings)
      graph.updateNode(layer.id, settings)
      const instance = expectDefined(graph.createInstance(card.id, page))
      if (scale !== 1) rescaleNodeTree(graph, instance.id, scale)
      const [changed] = graph.getChildren(instance.id)
      graph.updateNode(changed.id, plain)
      recordInstanceOverride(graph, changed.id, fieldsOf(settings))

      const once = await reopen(graph)
      expect(settingsOf(layerIn(once, 'INSTANCE'), settings)).toEqual(plain)
      expect(settingsOf(layerIn(once, 'COMPONENT'), settings)).toEqual(settings)
    })
  }

test('what an instance leaves alone still follows its component after a .fig', async () => {
  const { graph, page, card } = cardWith(FRAME)
  const instance = expectDefined(graph.createInstance(card.id, page))
  const [changed] = graph.getChildren(instance.id)
  graph.updateNode(changed.id, { htmlTag: 'nav', minWidth: 20 })
  recordInstanceOverride(graph, changed.id, ['htmlTag', 'minWidth'])

  const reopened = await reopen(graph)
  const component = named(reopened, 'Card', 'COMPONENT')
  reopened.updateNode(layerIn(reopened, 'COMPONENT').id, {
    htmlTag: 'main',
    layoutDirection: 'RTL',
    minWidth: 50,
    maxHeight: 300
  })
  reopened.syncInstances(component.id)
  const { htmlTag, layoutDirection, minWidth, maxHeight } = layerIn(reopened, 'INSTANCE')
  expect({ htmlTag, layoutDirection, minWidth, maxHeight }).toEqual({
    htmlTag: 'nav',
    layoutDirection: 'RTL',
    minWidth: 20,
    maxHeight: 300
  })
})

test('an instance and a component keep their cells in a grid drawn on the page', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  const grid = graph.createNode('FRAME', page, { name: 'Grid', layoutMode: 'GRID', ...GRID })
  const nested = graph.createNode('COMPONENT', grid.id, { name: 'Nested' })
  const instance = expectDefined(graph.createInstance(card.id, grid.id))
  const last = { column: 2, row: 1, columnSpan: 1, rowSpan: 1 }
  const wide = { column: 1, row: 1, columnSpan: 2, rowSpan: 1 }
  graph.updateNode(instance.id, { gridPosition: last })
  graph.updateNode(nested.id, { gridPosition: wide })

  const reopened = await reopen(graph)
  expect(named(reopened, 'Card', 'INSTANCE').gridPosition).toEqual(last)
  expect(named(reopened, 'Nested').gridPosition).toEqual(wide)
})

test('an instance moves a cell of its component’s grid, or lets it place itself', async () => {
  const { graph, page, card, layer } = cardWith(GRID)
  graph.updateNode(layer.id, GRID)
  const [cell] = graph.getChildren(layer.id)
  const place = { column: 2, row: 1, columnSpan: 1, rowSpan: 1 }
  graph.updateNode(cell.id, { gridPosition: place, layoutAlignSelf: 'MIN' })
  const moves: Settings[] = [
    { gridPosition: { ...place, column: 1 }, layoutAlignSelf: 'MAX' },
    { gridPosition: null, gridChildHorizontalAlign: 'CENTER' }
  ]
  for (const move of moves) {
    const instance = expectDefined(graph.createInstance(card.id, page))
    const [moved] = graph.getChildren(graph.getChildren(instance.id)[0].id)
    graph.updateNode(moved.id, move)
    recordInstanceOverride(graph, moved.id, fieldsOf(move))
  }

  const reopened = await reopen(await reopen(graph))
  const cells = [...reopened.getAllNodes()].filter((node) => node.name === 'Inside')
  const component = expectDefined(cells.find((node) => !node.componentId))
  expect(component).toMatchObject({ gridPosition: place, layoutAlignSelf: 'MIN' })
  const [first, second] = reopened
    .getChildren(reopened.getPages()[0].id)
    .filter((node) => node.type === 'INSTANCE')
    .map((node) => reopened.getChildren(reopened.getChildren(node.id)[0].id)[0])
  expect(first).toMatchObject(moves[0])
  expect(second).toMatchObject({ ...moves[1], layoutAlignSelf: 'MIN' })
})

test('the cells of a grid stay where they are when an instance changes its columns', async () => {
  const { graph, page, card, layer } = cardWith(GRID)
  graph.updateNode(layer.id, GRID)
  const [cell] = graph.getChildren(layer.id)
  const place = { column: 2, row: 1, columnSpan: 1, rowSpan: 1 }
  graph.updateNode(cell.id, { gridPosition: place })
  const instance = expectDefined(graph.createInstance(card.id, page))
  const [changed] = graph.getChildren(instance.id)
  const columns: SceneNode['gridTemplateColumns'] = [
    { sizing: 'FIXED', value: 10 },
    { sizing: 'FR', value: 1 }
  ]
  graph.updateNode(changed.id, { gridTemplateColumns: columns })
  recordInstanceOverride(graph, changed.id, ['gridTemplateColumns'])

  const reopened = await reopen(await reopen(graph))
  const grid = layerIn(reopened, 'INSTANCE')
  expect(grid.gridTemplateColumns).toEqual(columns)
  expect(reopened.getChildren(grid.id)[0].gridPosition).toEqual(place)
})
