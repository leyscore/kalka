import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { distanceToGuideSegment, getGuideScreenSegment } from '#core/canvas/guides/geometry'
import { hitTestGuides } from '#core/canvas/guides/hit-test'
import { computeGuideRedline } from '#core/canvas/guides/redlines'

const view = { panX: 25, panY: -10, zoom: 1.5, width: 640, height: 360 }

function page() {
  const graph = new SceneGraph()
  const { id } = graph.getPages()[0]
  graph.updateNode(id, { guides: [{ id: 'left', axis: 'x', position: 30 }] })
  const frame = graph.createNode('FRAME', id, {
    x: 60,
    y: 100,
    width: 200,
    height: 120,
    guides: [{ id: 'fold', axis: 'y', position: 40 }]
  })
  return { graph, pageId: id, frame }
}

describe('a guide on screen', () => {
  test('runs across the view on the page, and across its frame in one', () => {
    const { graph, pageId, frame } = page()
    const sheet = graph.getNode(pageId)
    if (!sheet) throw new Error('No page')
    const lines = [sheet, frame].map((owner) =>
      Object.values(getGuideScreenSegment(graph, owner, owner.guides[0], view))
    )
    // 30 and 140 on the page, zoomed and moved.
    expect(lines).toEqual([
      [70, 0, 70, 360],
      [115, 200, 415, 200]
    ])
    const across = getGuideScreenSegment(graph, sheet, { axis: 'y', position: 30 }, view)
    expect(across).toEqual({ x1: 0, y1: 35, x2: 640, y2: 35 })
  })

  test('is found within a few pixels, the nearest first', () => {
    const { graph, pageId, frame } = page()
    const at = (x: number, y: number) => {
      const hit = hitTestGuides(graph, { ...view, pageId }, { x, y })
      return hit && [hit.guideId, hit.ownerId, hit.position, hit.distance]
    }
    expect(at(73, 300)).toEqual(['left', pageId, 30, 3])
    expect(at(200, 196)).toEqual(['fold', frame.id, 40, 4])
    expect(at(90, 300)).toBeNull()
    graph.updateNode(frame.id, { x: 0 })
    expect(at(74, 201)?.[0]).toBe('fold')
    expect(at(71, 203)?.[0]).toBe('left')
  })

  test('is as far as its nearest end from a point beyond it', () => {
    const line = { x1: 0, y1: 8, x2: 30, y2: 8 }
    expect(distanceToGuideSegment(12, 1, line)).toBe(7)
    expect(distanceToGuideSegment(33, 12, line)).toBe(5)
    expect(distanceToGuideSegment(-6, 0, line)).toBe(10)
  })
})

describe('the distance shown while a guide is placed', () => {
  function laidOut() {
    const { graph, pageId, frame } = page()
    const box = graph.createNode('RECTANGLE', frame.id, { x: 50, y: 20, width: 40, height: 60 })
    const far = graph.createNode('FRAME', frame.id, { x: 150, y: 20, width: 40, height: 60 })
    const place = (axis: 'x' | 'y', position: number, frameId = frame.id) => {
      const shown = computeGuideRedline(graph, pageId, { ownerId: frameId, axis, position })
      return shown && { on: shown.targetId, ...shown.segment }
    }
    return { graph, frame, box, far, place }
  }

  test('is the one to the frame from outside it', () => {
    const { frame, place } = laidOut()
    const line = { on: frame.id, axis: 'x', cross: 160 }
    expect(place('x', 35)).toEqual({ ...line, axis: 'x', from: 35, to: 60, value: 25 })
    expect(place('x', 270)).toEqual({ ...line, axis: 'x', from: 260, to: 270, value: 10 })
  })

  test('is the one to the nearest layer inside it', () => {
    const { graph, box, far, place } = laidOut()
    // The box is from 110 to 150 on the page, the other from 210 to 250.
    expect(place('x', 95)).toEqual({
      on: box.id,
      axis: 'x',
      from: 95,
      to: 110,
      cross: 150,
      value: 15
    })
    expect(place('x', 190)).toMatchObject({ on: far.id, from: 190, to: 210 })
    expect(place('y', 190)).toMatchObject({ on: box.id, from: 180, to: 190, cross: 130 })
    graph.updateNode(box.id, { visible: false })
    expect(place('x', 95)).toMatchObject({ on: far.id, value: 115 })
  })

  test('is none in a frame that is not on the page itself', () => {
    const { far, place } = laidOut()
    expect(place('x', 0, far.id)).toBeNull()
  })
})
