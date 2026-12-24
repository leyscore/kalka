import { describe, expect, test } from 'bun:test'

import {
  collectResizeDescendants,
  computeConstrainedResizeChanges,
  constrainedChildRect,
  createResizeSnapshot,
  scaledGeometryChanges
} from '#scene-graph/resize'
import type { ConstraintType } from '#scene-graph/types'

import { SceneGraph, type NodeType, type SceneNode } from '@kalka/scene-graph'

import { pathBlob, stroke } from './geometry/layers'
import { openPath, segment } from './networks'

const SMALL = { width: 100, height: 100 }
const LARGE = { width: 200, height: 150 }

describe('a layer in a resized parent', () => {
  const box = { x: 10, y: 20, width: 30, height: 40 }

  test.each<[ConstraintType, x: number, width: number]>([
    ['MIN', 10, 30],
    ['MAX', 110, 30],
    ['CENTER', 60, 30],
    ['STRETCH', 10, 130],
    ['SCALE', 20, 60]
  ])('constrained by %s', (constraint, x, width) => {
    const resized = constrainedChildRect(box, SMALL, LARGE, constraint, 'MIN')
    expect(resized).toEqual({ x, y: 20, width, height: 40 })
  })

  test('never gets thinner than a pixel', () => {
    const tiny = { width: 1, height: 1 }
    const { width } = constrainedChildRect(box, SMALL, tiny, 'STRETCH', 'MIN')
    const { height } = constrainedChildRect(box, SMALL, tiny, 'MIN', 'SCALE')
    expect([width, height]).toEqual([1, 1])
  })
})

/** A layer on a page of its own, resized from 100 by 100. */
function changesTo(fields: Partial<SceneNode>, { width, height } = LARGE) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const layer = graph.createNode('VECTOR', page.id, { ...SMALL, ...fields })
  return scaledGeometryChanges(
    createResizeSnapshot(layer),
    { width: 100, height: 100 },
    { width, height }
  )
}

describe('what a resized layer draws', () => {
  test('grows with it, handles and stored outlines too', () => {
    const path = openPath([0, 0], [100, 100])
    path.segments = [segment(0, 1, { x: 10, y: 0 }, { x: 0, y: -10 })]
    const outline = { windingRule: 'NONZERO' as const, ...pathBlob([1, 10, 10]) }
    const changes = changesTo({ vectorNetwork: path, fillGeometry: [outline] })
    expect(changes.vectorNetwork?.vertices[1]).toEqual({ x: 200, y: 150 })
    expect(changes.vectorNetwork?.segments).toEqual([
      segment(0, 1, { x: 20, y: 0 }, { x: 0, y: -15 })
    ])
    expect(changes.fillGeometry?.[0].commandsBlob).toEqual(pathBlob([1, 20, 15]).commandsBlob)
  })

  test('has strokes thicker by the average of both axes', () => {
    const { strokes } = changesTo({ strokes: [stroke('CENTER', 4)] })
    expect(strokes?.map(({ weight }) => weight)).toEqual([7])
  })

  test('keeps letters along a path, and lets other text be laid out again', () => {
    const letter = { x: 10, y: 10, fontSize: 12, ...pathBlob() }
    const scaled = { ...letter, x: 20, y: 15, scaleX: 2, scaleY: 1.5 }
    const textPathBox = { x: 0, y: 10, width: 50, height: 20 }
    expect(changesTo({ derivedTextGlyphs: [letter] })).toEqual({})
    expect(changesTo({ derivedTextGlyphs: [letter], textPathBox })).toEqual({
      derivedTextGlyphs: [scaled],
      textPathBox: { x: 0, y: 15, width: 100, height: 30 }
    })
    expect(changesTo({ derivedTextGlyphs: [{ ...letter, rotation: 1 }] })).toEqual({
      derivedTextGlyphs: [{ ...scaled, rotation: 1 }]
    })
  })

  test('stays as it is at the same size', () => {
    expect(changesTo({ strokes: [stroke('CENTER', 4)] }, SMALL)).toEqual({})
  })
})

describe('layers inside a resized one', () => {
  function setup(type: NodeType, fields: Partial<SceneNode> = {}) {
    const graph = new SceneGraph()
    const root = graph.createNode(type, graph.getPages()[0].id, { ...SMALL, ...fields })
    const add = (parent: SceneNode, layer: Partial<SceneNode> = {}, kind: NodeType = 'RECTANGLE') =>
      graph.createNode(kind, parent.id, { x: 10, y: 10, width: 20, height: 20, ...layer })
    const resize = () => {
      const originals = collectResizeDescendants(graph, root.id) ?? new Map()
      return computeConstrainedResizeChanges(graph, root.id, SMALL, LARGE, originals)
    }
    return { graph, root, add, resize }
  }

  test('are scaled by a group, whatever their constraints', () => {
    const { root, add, resize } = setup('GROUP')
    const layer = add(root, { horizontalConstraint: 'MAX' })
    expect(resize().get(layer.id)).toMatchObject({ x: 20, y: 15, width: 40, height: 30 })
  })

  test('follow their constraints in a frame, and pass their own growth on', () => {
    const { root, add, resize } = setup('FRAME')
    const inner = add(root, { horizontalConstraint: 'STRETCH' }, 'FRAME')
    const leaf = add(inner, { horizontalConstraint: 'MAX', width: 5 })
    const changes = resize()
    expect(changes.get(inner.id)).toMatchObject({ x: 10, width: 120 })
    expect(changes.get(leaf.id)).toMatchObject({ x: 110, width: 5 })
  })

  test('are placed by a layout, unless they sit outside its flow', () => {
    const { graph, root, add, resize } = setup('FRAME', { layoutMode: 'HORIZONTAL' })
    const inFlow = add(root, {}, 'FRAME')
    const leaf = add(inFlow, { horizontalConstraint: 'MAX' })
    const apart = add(root, { layoutPositioning: 'ABSOLUTE', horizontalConstraint: 'MAX' })
    const originals = collectResizeDescendants(graph, root.id) ?? new Map()
    // Layout has given the frame twice the room meanwhile.
    graph.updateNode(inFlow.id, { width: 40 })
    const changes = computeConstrainedResizeChanges(graph, root.id, SMALL, LARGE, originals)
    expect([...changes.keys()]).toEqual([leaf.id, apart.id])
    expect(changes.get(leaf.id)).toMatchObject({ x: 30 })
    expect(changes.get(apart.id)).toMatchObject({ x: 110 })
    expect(resize().size).toBe(2)
  })

  test('are left to the page they were written in, unless a constraint holds them', () => {
    const { root, add, resize } = setup('FRAME')
    const card = add(root, { writtenElement: 4 })
    const pinned = add(root, { writtenElement: 5, horizontalConstraint: 'MAX' })
    expect(resize().has(card.id)).toBe(false)
    expect(resize().get(pinned.id)).toMatchObject({ x: 110 })
  })

  test('are none for a layer that holds nothing, or that never resizes what it holds', () => {
    const empty = setup('FRAME')
    expect(collectResizeDescendants(empty.graph, empty.root.id)).toBeNull()
    const section = setup('SECTION')
    section.add(section.root)
    expect(collectResizeDescendants(section.graph, section.root.id)).toBeNull()
  })
})
