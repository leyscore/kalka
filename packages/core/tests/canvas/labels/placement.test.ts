import { describe, expect, test } from 'bun:test'

import { INK } from '#core-tests/helpers/canvas/stage'

import { SceneGraph, type NodeType, type SceneNode } from '@kalka/scene-graph'
import Matrix from '@kalka/scene-graph/matrix'

import { canvasLabelForeground } from '#core/canvas'
import { LabelCache } from '#core/canvas/labels/cache'
import {
  hitTestComponentLabel,
  hitTestFrameTitle,
  hitTestSectionTitle,
  type LabelHitOptions
} from '#core/canvas/labels/hit-test'
import { labelLayout, labelsShownAt } from '#core/canvas/labels/layout'
import {
  frameLabelPlacement,
  labelLocalPoint,
  labelScreenMatrix,
  labelTransform
} from '#core/canvas/labels/transform'
import { createSceneGeometry } from '#core/geometry'

const LETTER = 7

/** Labels whose letters are all 7 pixels wide, however large they are. */
const measure: LabelHitOptions['measure'] = ({ name }, { fontSize }) => ({
  width: name.length * LETTER,
  height: fontSize
})

function sheet() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  return {
    graph,
    pageId,
    add: (type: NodeType, props: Partial<SceneNode>, parentId = pageId) =>
      graph.createNode(type, parentId, props),
    /** The frame whose name is at a point of the page. */
    titleAt: (x: number, y: number, zoom = 1, options: LabelHitOptions = {}) =>
      hitTestFrameTitle(graph, x, y, zoom, pageId, null, undefined, { measure, ...options })
        ?.name ?? null
  }
}

/** A frame in a section, both at right angles to the page. */
function nested() {
  const page = sheet()
  const section = page.add('SECTION', { name: 'Flow', x: 40, y: 60, width: 160, height: 80 })
  const frame = page.add('FRAME', { name: 'Step', x: 30, y: 20, width: 70, height: 30 }, section.id)
  return { ...page, section, frame }
}

const rounded = ({ x, y, rotation }: { x: number; y: number; rotation: number }) =>
  [x, y, rotation].map((value) => Math.round(value * 1e6) / 1e6 + 0)

describe('the room a label takes', () => {
  const text = { width: 90, height: 12 }

  test('over a section, a tag with space around its text', () => {
    expect(labelLayout('section', { screenWidth: 200, inside: false, text })).toMatchObject({
      bounds: { x: 0, y: -30, width: 102, height: 24 },
      text: { x: 6, y: -24 },
      fontWeight: 600,
      maxTextWidth: 188
    })
  })

  test('in the corner of a section that is in another, no wider than it', () => {
    expect(labelLayout('section', { screenWidth: 50, inside: true, text })).toMatchObject({
      bounds: { x: 6, y: 6, width: 44, height: 24 },
      text: { x: 12, y: 12 },
      maxTextWidth: 32
    })
    expect(labelLayout('section', { screenWidth: 6, inside: true, text })).toBeNull()
  })

  test('over a component, its icon and what is left for its name', () => {
    const label = labelLayout('component', { screenWidth: 70, inside: false, text })
    if (!label?.icon) throw new Error('A component has an icon')
    const { bounds, icon } = label
    expect(bounds.width).toBe(70)
    expect(bounds.y).toBeLessThanOrEqual(icon.y)
    expect(bounds.y + bounds.height).toBeGreaterThanOrEqual(icon.y + icon.height)
    expect(label.text.x).toBeGreaterThan(icon.width)
    expect(label.maxTextWidth).toBe(70 - label.text.x)
    expect(labelLayout('component', { screenWidth: label.text.x })).toBeNull()
  })

  test('is none for the names of frames when the view is far out', () => {
    expect(
      (['frame', 'section', 'component'] as const).map((kind) => labelsShownAt(kind, 0.04))
    ).toEqual([false, true, true])
    expect(labelsShownAt('frame', 0.3)).toBe(true)
  })
})

describe('where a label goes', () => {
  test('turns with what its layer is in, already while it is being turned', () => {
    const { graph, section, frame } = nested()
    const turning = { nodeId: section.id, angle: 90 }
    // The section turns about its middle, at 120, 100: 50 left and 20 up become 20 right and 50 up.
    const corner = labelTransform(frame, graph, turning)
    expect(rounded(corner)).toEqual([140, 50, 90])
    const under = labelTransform(frame, graph, turning, { x: 70, y: 30 })
    expect(rounded(under)).toEqual([110, 120, 90])
    const box = createSceneGeometry(graph, turning).bounds(frame)
    expect([section.rotation, frame.rotation]).toEqual([0, 0])

    graph.updateNode(section.id, { rotation: 90 })
    expect(labelTransform(frame, graph, null)).toEqual(corner)
    expect(createSceneGeometry(graph, null).bounds(frame)).toEqual(box)
  })

  test.each([
    [30, 30, false],
    [60, -30, true],
    [130, 40, true],
    [135, -45, false],
    [45, -45, true],
    [-45, -45, false],
    [-135, -45, true],
    [180, 0, false],
    [-160, 20, false]
  ])('the name of a frame turned by %d reads at %d', (rotation, reads, onItsSide) => {
    const { graph, frame } = nested()
    const turning = { nodeId: frame.id, angle: rotation }
    const early = frameLabelPlacement(frame, graph, turning)
    graph.updateNode(frame.id, { rotation })
    const start = frameLabelPlacement(frame, graph, null)
    expect(early).toEqual(start)
    expect(start.rotation).toBeCloseTo(reads, 6)
    expect([start.width, start.height]).toEqual(onItsSide ? [30, 70] : [70, 30])

    // The other end of the box is across it, along the way the name runs.
    const end = frameLabelPlacement(frame, graph, null, { x: 1, y: 1 })
    const back = Matrix.mapPoint(Matrix.rotated((-start.rotation * Math.PI) / 180), {
      x: end.x - start.x,
      y: end.y - start.y
    })
    expect(back.x).toBeCloseTo(start.width, 6)
    expect(back.y).toBeCloseTo(start.height, 6)
  })

  test.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true]
  ])('is outside a mirrored frame, where a click finds it (%p, %p)', (flipX, flipY) => {
    const { graph, add, titleAt } = sheet()
    const section = add('SECTION', { x: 90, y: 70, width: 300, height: 220, rotation: 20, flipX })
    const inside = { x: 60, y: 50, width: 150, height: 90, rotation: -50, flipY }
    const frame = add('FRAME', { ...inside, name: 'Mirrored' }, section.id)
    const preview = { nodeId: section.id, angle: 65 }
    const place = frameLabelPlacement(frame, graph, preview)

    const onScreen = Matrix.mapPoint(labelScreenMatrix(place, { panX: 0, panY: 0, zoom: 4 }), {
      x: 5,
      y: -12
    })
    const onPage = { x: onScreen.x / 4, y: onScreen.y / 4 }
    const back = labelLocalPoint(place, 4, onPage)
    expect([back?.x, back?.y].map((value) => Math.round((value ?? 0) * 1e6) / 1e6)).toEqual([
      5, -12
    ])
    const { x, y } = createSceneGeometry(graph, preview).toLocal(frame, onPage) ?? { x: 0, y: 0 }
    expect(x >= 0 && x <= frame.width && y >= 0 && y <= frame.height).toBe(false)
    expect(titleAt(onPage.x, onPage.y, 4, { preview })).toBe('Mirrored')
  })

  test('is in view with the place its section is being turned to', () => {
    const { graph, pageId, section } = nested()
    const labels = new LabelCache()
    labels.update(graph, pageId)
    // Over the section, but in it once it stands on its side.
    const viewport = { x: 110, y: 25, w: 10, h: 10 }
    const seen = (angle: number) =>
      labels.getSections(graph, viewport, { nodeId: section.id, angle }).map(({ node }) => node.id)
    expect([seen(0), seen(90)]).toEqual([[], [section.id]])
    labels.dispose()
  })
})

describe('a click on a name', () => {
  test('picks the section or the frame it is drawn for once they are turned', () => {
    const { graph, pageId, section, titleAt } = nested()
    graph.updateNode(section.id, { rotation: 90 })
    const labels = new LabelCache()
    labels.update(graph, pageId)
    // The corner of the section is now at 160, 20, with its title to the right of it.
    for (const known of [undefined, labels])
      expect(hitTestSectionTitle(graph, 175, 30, 1, pageId, null, known, { measure })?.id).toBe(
        section.id
      )
    labels.dispose()
    // The frame is from 110 to 140 and from 50 on: its name reads along its short side.
    expect(titleAt(115, 40)).toBe('Step')
    expect(titleAt(150, 55)).toBeNull()
  })

  test('picks a frame on the page or in a section, not one in a frame', () => {
    const { graph, add, titleAt } = sheet()
    const outer = add('FRAME', { name: 'Page', x: 50, y: 50, width: 300, height: 300 })
    add('FRAME', { name: 'Card', x: 30, y: 60, width: 90, height: 90 }, outer.id)
    const section = add('SECTION', { x: 500, y: 50, width: 300, height: 300 })
    add('FRAME', { name: 'Step', x: 30, y: 60, width: 90, height: 90 }, section.id)
    expect([titleAt(55, 40), titleAt(535, 100), titleAt(85, 100)]).toEqual(['Page', 'Step', null])
    graph.updateNode(outer.id, { locked: true })
    expect(titleAt(55, 40)).toBeNull()
    graph.updateNode(outer.id, { locked: false, visible: false })
    expect(titleAt(55, 40)).toBeNull()
  })

  test('misses the part of a name that is cut off, and names that are not drawn', () => {
    const { graph, pageId, add, titleAt } = sheet()
    const name = 'Longer than its frame'
    const frame = add('FRAME', { name, x: 50, y: 50, width: 60, height: 60 })
    add('COMPONENT', { name: 'Inside', width: 50, height: 30 }, frame.id)
    expect([titleAt(105, 40), titleAt(115, 40), titleAt(55, 49)]).toEqual([name, null, null])
    expect(hitTestComponentLabel(graph, 55, 40, 1, pageId, null, undefined, { measure })).toBeNull()
    graph.updateNode(frame.id, { name: 'Tab' })
    expect([titleAt(70, 40), titleAt(72, 40)]).toEqual(['Tab', null])
  })

  test('finds the name of a frame that is itself just out of view', () => {
    const { add, titleAt } = sheet()
    add('FRAME', { name: 'Next', x: 20, y: 304, width: 100, height: 80 })
    const viewport = { x: 0, y: 0, w: 500, h: 300 }
    expect(titleAt(24, 296, 1, { viewport })).toBe('Next')
  })

  test('is as large on the page as the view is far out, until names are gone', () => {
    const { add, titleAt } = sheet()
    add('FRAME', { name: 'Home', x: 800, y: 900, width: 1200, height: 700 })
    // 10 pixels over its corner.
    expect([titleAt(810, 860, 0.25), titleAt(810, 860)]).toEqual(['Home', null])
    expect(titleAt(850, 650, 0.04)).toBeNull()
  })

  test('reads the width of its letters from the font it is given', () => {
    const { graph, pageId, add } = sheet()
    add('FRAME', { name: 'Font', x: 50, y: 50, width: 300, height: 60 })
    const font = {
      getGlyphIDs: (text: string) => new Uint16Array(text.length),
      getGlyphWidths: (ids: Uint16Array) => new Float32Array(ids.length).fill(LETTER)
    } as Parameters<typeof hitTestFrameTitle>[5]
    const at = (x: number) => hitTestFrameTitle(graph, x, 40, 1, pageId, font)?.name ?? null
    expect([at(77), at(79)]).toEqual(['Font', null])
  })
})

test('a name is black or white, whichever is easier to read over its color on the canvas', () => {
  const white = { ...INK, r: 1, g: 1, b: 1 }
  const gray = (level: number, a = 1) => ({ r: level, g: level, b: level, a })
  expect([canvasLabelForeground(gray(0.48)), canvasLabelForeground(gray(0.4))]).toEqual([
    INK,
    white
  ])
  const faint = gray(0, 0.15)
  expect([canvasLabelForeground(faint, white), canvasLabelForeground(faint, INK)]).toEqual([
    INK,
    white
  ])
})
