import { describe, expect, test } from 'bun:test'

import { SceneGraph, type Fill, type NodeType, type SceneNode } from '@kalka/scene-graph'

// The layer index only narrows where hit tests look: every answer must match a full walk.

/** A seeded generator, so a failure replays the same document. */
function generator(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
  return {
    next,
    int: (max: number) => Math.floor(next() * max),
    chance: (p: number) => next() < p,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]
  }
}

type Random = ReturnType<typeof generator>

const CONTAINERS: NodeType[] = ['FRAME', 'FRAME', 'GROUP', 'SECTION', 'COMPONENT', 'INSTANCE']
const LEAVES: NodeType[] = ['RECTANGLE', 'ELLIPSE', 'TEXT', 'LINE']

function placement(random: Random, spread: number): Partial<SceneNode> {
  return {
    x: random.int(spread) - spread / 4,
    y: random.int(spread) - spread / 4,
    width: 5 + random.int(spread / 2),
    height: random.chance(0.05) ? 0 : 5 + random.int(spread / 2),
    rotation: random.chance(0.2) ? random.int(360) - 180 : 0,
    flipX: random.chance(0.1),
    flipY: random.chance(0.1),
    visible: !random.chance(0.08),
    locked: random.chance(0.08),
    fills: random.chance(0.5)
      ? [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
      : []
  }
}

function grow(graph: SceneGraph, random: Random, parentId: string, depth: number, spread: number) {
  const count = depth === 0 ? 30 + random.int(15) : 2 + random.int(6)
  for (let index = 0; index < count; index++) {
    const container = depth < 3 && random.chance(0.45)
    const type = container ? random.pick(CONTAINERS) : random.pick(LEAVES)
    const node = graph.createNode(type, parentId, {
      ...placement(random, spread),
      clipsContent: type === 'FRAME' && random.chance(0.4),
      layoutMode: type === 'FRAME' && random.chance(0.3) ? 'VERTICAL' : 'NONE'
    })
    if (container) grow(graph, random, node.id, depth + 1, spread / 2)
  }
}

function buildDocument(seed: number) {
  const random = generator(seed)
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const other = graph.addPage('Other')
  grow(graph, random, page.id, 0, 2000)
  grow(graph, random, other.id, 0, 2000)
  return { graph, random, page, other }
}

function layers(graph: SceneGraph, pageId: string): SceneNode[] {
  return [...graph.getAllNodes()].filter(
    (node) => node.id !== pageId && graph.isDescendant(node.id, pageId)
  )
}

/** Points anywhere on the page, and on the corners and edges of layers, where rounding bites. */
function points(graph: SceneGraph, random: Random, pageId: string, count: number) {
  const found: [number, number][] = []
  const all = layers(graph, pageId)
  for (let index = 0; index < count; index++) {
    if (index % 3 > 0 && all.length > 0) {
      const box = graph.getAbsoluteBounds(random.pick(all).id)
      const x = random.pick([box.x, box.x + box.width, box.x + box.width * random.next()])
      const y = random.pick([box.y, box.y + box.height, box.y + box.height * random.next()])
      found.push([x, y])
    } else {
      found.push([random.int(3000) - 700, random.int(3000) - 700])
    }
  }
  return found
}

/** Every hit test's answer at the point, by id. */
function answers(graph: SceneGraph, random: Random, pageId: string, x: number, y: number) {
  const selected = new Set(
    layers(graph, pageId)
      .filter(() => random.chance(0.01))
      .map((node) => node.id)
  )
  return (index: boolean) => {
    graph.layerIndex.minLayers = index ? 0 : Number.POSITIVE_INFINITY
    return [
      graph.hitTest({ x, y }, pageId),
      graph.hitTestDeep({ x, y }, { scopeId: pageId }),
      graph.hitTestDeep({ x, y }, { scopeId: pageId, pad: 3, skipLocked: true }),
      graph.hitTestSelectable({ x, y }, new Set(), { scopeId: pageId, pad: 2 }),
      graph.hitTestSelectable({ x, y }, selected, { scopeId: pageId }),
      graph.hitTestOpenContainer({ x, y }, pageId),
      graph.hitTestDropTarget({ x, y }, { scopeId: pageId })
    ].map((hit) => hit?.id ?? null)
  }
}

function expectSameAnswers(
  graph: SceneGraph,
  random: Random,
  pageId: string,
  count = 150,
  minimumHits = count / 5
) {
  let hits = 0
  for (const [x, y] of points(graph, random, pageId, count)) {
    const at = answers(graph, random, pageId, x, y)
    const walked = at(false)
    expect(at(true)).toEqual(walked)
    if (walked.some((id) => id !== null)) hits++
  }
  // The points must hit something, or the comparison proves nothing.
  expect(hits).toBeGreaterThanOrEqual(minimumHits)
}

function edit(graph: SceneGraph, random: Random, page: SceneNode, other: SceneNode) {
  const all = layers(graph, page.id)
  for (let step = 0; step < 25; step++) {
    const node = random.pick(all)
    if (!graph.getNode(node.id)) continue
    const action = random.int(10)
    if (action === 0) graph.updateNode(node.id, { x: node.x + random.int(400) - 200 })
    else if (action === 1) graph.updateNode(node.id, { width: 5 + random.int(600) })
    else if (action === 2) graph.updateNode(node.id, { rotation: random.int(360) - 180 })
    else if (action === 3) graph.updateNodePreview(node.id, { y: node.y + random.int(400) - 200 })
    else if (action === 4) {
      const target = random.pick(all)
      if (graph.getNode(target.id) && CONTAINERS.includes(target.type))
        graph.reparentNode(node.id, target.id)
    } else if (action === 5) graph.deleteNode(node.id)
    else if (action === 6) graph.reparentNode(node.id, random.chance(0.5) ? other.id : page.id)
    else
      graph.createNode(random.pick(LEAVES), page.id, {
        ...placement(random, 2000),
        visible: true,
        locked: false
      })
  }
}

describe('layer index', () => {
  // Reads every layer many times, as the next one does, so the test lock on layers slows it.
  test('hit tests on an indexed page answer as a full walk does', () => {
    for (const seed of [1, 2, 3]) {
      const { graph, random, page } = buildDocument(seed)
      expectSameAnswers(graph, random, page.id)
    }
  }, 30_000)

  // Thousands of full walks read every layer, which the test lock on layers slows down.
  test('keeps answering as a full walk does while layers move, resize, rotate and leave', () => {
    for (const seed of [4, 5]) {
      const { graph, random, page, other } = buildDocument(seed)
      expectSameAnswers(graph, random, page.id, 50)
      for (let round = 0; round < 6; round++) {
        edit(graph, random, page, other)
        expectSameAnswers(graph, random, page.id, 80)
        expectSameAnswers(graph, random, other.id, 30, 0)
      }
    }
  }, 30_000)

  test('indexes a large page over several lookups, walking it meanwhile', () => {
    const { graph, random, page, other } = buildDocument(8)
    graph.layerIndex.minLayers = 0
    graph.layerIndex.buildStep = 40
    const lookups = () => {
      let count = 1
      while (!graph.layerIndex.around(page.id, 0, 0, 0)) count++
      return count
    }
    expect(graph.layerIndex.around(page.id, 0, 0, 0)).toBeUndefined()
    // Layers that move while the page is being indexed are written again once it is complete.
    edit(graph, random, page, other)
    expect(lookups()).toBeGreaterThan(2)
    expectSameAnswers(graph, random, page.id, 80)
    // Looking at another page starts its own build, and the first page stays indexed.
    expect(graph.layerIndex.around(other.id, 0, 0, 0)).toBeUndefined()
    expect(graph.layerIndex.around(page.id, 0, 0, 0)).toBeDefined()
    expectSameAnswers(graph, random, other.id, 30, 0)
  })

  test('a page indexed ahead has nothing left to index when a point is looked up', () => {
    const { graph } = buildDocument(5)
    const page = graph.getPages()[0].id
    expect(graph.layerIndex.isReady(page)).toBe(true)
    graph.layerIndex.minLayers = 0
    graph.layerIndex.buildStep = 40
    expect(graph.layerIndex.isReady(page)).toBe(false)
    let steps = 0
    while (!graph.layerIndex.isReady(page) && steps < 100) {
      graph.layerIndex.prepare(page)
      steps++
    }
    expect(steps).toBeGreaterThan(1)
    expect(steps).toBeLessThan(100)
    expect(graph.layerIndex.around(page, 10, 10, 0)).toBeDefined()
    graph.layerIndex.reset()
    expect(graph.layerIndex.isReady(page)).toBe(false)
  })

  test('a new size moves the layers inside only when the container is rotated or flipped', () => {
    const graph = new SceneGraph()
    const [page] = graph.getPages()
    graph.layerIndex.minLayers = 0
    const fills: Fill[] = [
      { type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }
    ]
    const frame = graph.createNode('FRAME', page.id, { x: 0, y: 0, width: 100, height: 100, fills })
    const child = graph.createNode('RECTANGLE', frame.id, { x: 0, y: 0, width: 10, height: 10 })
    expect(graph.hitTestDeep({ x: 95, y: 95 }, { scopeId: page.id })?.id).toBe(frame.id)

    // Not rotated: the frame's box grows, the child stays at its corner.
    graph.updateNode(frame.id, { width: 400, height: 400 })
    expect(graph.hitTestDeep({ x: 350, y: 350 }, { scopeId: page.id })?.id).toBe(frame.id)
    expect(graph.hitTestDeep({ x: 5, y: 5 }, { scopeId: page.id })?.id).toBe(child.id)

    // Rotated half a turn around its center: a new size moves the center, and the child with it.
    graph.updateNode(frame.id, { rotation: 180 })
    expect(graph.hitTestDeep({ x: 395, y: 395 }, { scopeId: page.id })?.id).toBe(child.id)
    graph.updateNode(frame.id, { width: 200, height: 200 })
    expect(graph.hitTestDeep({ x: 195, y: 195 }, { scopeId: page.id })?.id).toBe(child.id)
    graph.updateNodePreview(frame.id, { width: 300, height: 300 })
    expect(graph.hitTestDeep({ x: 295, y: 295 }, { scopeId: page.id })?.id).toBe(child.id)

    // Flipped: the same around the flip's center.
    graph.updateNode(frame.id, { rotation: 0, flipX: true })
    graph.hitTestDeep({ x: 0, y: 0 }, { scopeId: page.id })
    graph.updateNode(frame.id, { width: 500 })
    expect(graph.hitTestDeep({ x: 495, y: 5 }, { scopeId: page.id })?.id).toBe(child.id)
  })

  test('starts over after nodes are written without events', () => {
    const graph = new SceneGraph()
    const [page] = graph.getPages()
    graph.layerIndex.minLayers = 0
    const fill: Fill[] = [
      { type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
    ]
    const shape = (x: number) =>
      graph.createNode('RECTANGLE', page.id, { x, y: 0, width: 10, height: 10, fills: fill })
    const first = shape(0)
    const second = shape(100)
    expect(graph.hitTest({ x: 5, y: 5 }, page.id)?.id).toBe(first.id)

    graph.setNodeRaw({ ...first, x: 300 })
    graph.clearAbsPosCache()
    expect(graph.hitTest({ x: 305, y: 5 }, page.id)?.id).toBe(first.id)

    const lowered = [...graph.nodeEntries()].map(([id, node]): [string, SceneNode] => [
      id,
      node.type === 'RECTANGLE' ? { ...node, y: 50 } : node
    ])
    graph.replaceNodes(new Map(lowered))
    expect(graph.hitTest({ x: 105, y: 55 }, page.id)?.id).toBe(second.id)

    graph.updateNode(page.id, { childIds: [second.id] })
    graph.deleteNodeRaw(first.id)
    expect(graph.hitTest({ x: 105, y: 55 }, page.id)?.id).toBe(second.id)
  })

  test('narrows a lookup to the layers around the point and their ancestors', () => {
    const graph = new SceneGraph()
    const [page] = graph.getPages()
    graph.layerIndex.minLayers = 0
    const frame = graph.createNode('FRAME', page.id, { x: 0, y: 0, width: 100, height: 100 })
    const inside = graph.createNode('RECTANGLE', frame.id, { x: 10, y: 10, width: 10, height: 10 })
    const far = graph.createNode('RECTANGLE', page.id, { x: 900, y: 900, width: 10, height: 10 })
    const near = (x: number, y: number) =>
      [...(graph.layerIndex.around(page.id, x, y, 0)?.layers ?? [])].filter((id) =>
        graph.isDescendant(id, page.id)
      )
    /** Whether a hit test at the point looks at the layer: near it, or inside a moving one. */
    const looksAt = (x: number, y: number, id: string) => {
      const around = graph.layerIndex.around(page.id, x, y, 0)
      return (
        !!around &&
        (around.layers.has(id) ||
          [...around.moving].some((moving) => graph.isDescendant(id, moving)))
      )
    }
    const sorted = (ids: string[]) => ids.sort((a, b) => a.localeCompare(b))
    expect(sorted(near(15, 15))).toEqual(sorted([inside.id, frame.id, page.id]))
    expect(sorted(near(905, 905))).toEqual(sorted([far.id, page.id]))

    // A container that moves is looked into whole until a lookup finds it still.
    graph.updateNode(frame.id, { x: 500 })
    expect(graph.hitTestDeep({ x: 515, y: 15 }, { scopeId: page.id })?.id).toBe(inside.id)
    graph.updateNode(frame.id, { x: 600 })
    expect(looksAt(615, 15, inside.id)).toBe(true)
    graph.updateNode(frame.id, { x: 500 })
    expect(looksAt(515, 15, inside.id)).toBe(true)
    expect(graph.layerIndex.around(page.id, 515, 15, 0)?.moving.size).toBe(0)
    expect(near(515, 15)).toContain(inside.id)
    expect(near(15, 15)).toEqual([])

    // These keep the layer's own x and y, so it moves with its new parent.
    graph.insertChildAt(far.id, frame.id, 0)
    expect(looksAt(1405, 905, far.id)).toBe(true)
    expect(looksAt(905, 905, far.id)).toBe(false)
    graph.reorderChild(far.id, page.id, 0)
    expect(looksAt(905, 905, far.id)).toBe(true)
    graph.reparentNode(inside.id, page.id)
    expect(looksAt(515, 15, inside.id)).toBe(true)
    graph.deleteNode(inside.id)
    expect(near(515, 15)).not.toContain(inside.id)

    // A small document walks instead.
    graph.layerIndex.minLayers = 1000
    expect(graph.layerIndex.around(page.id, 15, 15, 0)).toBeUndefined()
  })
})
