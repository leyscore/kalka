import { describe, expect, test } from 'bun:test'

import {
  hitTestIssueMarkers,
  layoutIssueMarkers,
  type DesignIssueMarker,
  type IssueMarkerLayoutOptions
} from '@kalka/core/canvas'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

type Box = [x: number, y: number, width: number, height: number]
type View = IssueMarkerLayoutOptions['view']

const SEEN: View = { width: 800, height: 600, zoom: 1, panX: 0, panY: 0, insetTop: 0, insetLeft: 0 }

const at = ([x, y, width, height]: Box) => ({ x, y, width, height })
const warn = ({ id }: SceneNode, count = 1): DesignIssueMarker => ({
  nodeId: id,
  severity: 'warning',
  count
})
const fail = (layer: SceneNode): DesignIssueMarker => ({ ...warn(layer), severity: 'error' })

/** A page seen through a window of 800 × 600, one pixel for each of the page unless zoomed. */
function openPage() {
  const graph = new SceneGraph()
  const [{ id: pageId }] = graph.getPages()
  return {
    graph,
    pageId,
    frame: (box: Box, more: Partial<SceneNode> = {}, parentId = pageId) =>
      graph.createNode('FRAME', parentId, { ...at(box), ...more }),
    mark: (
      issues: DesignIssueMarker[],
      {
        view,
        ...more
      }: { view?: Partial<View> } & Omit<Partial<IssueMarkerLayoutOptions>, 'view'> = {}
    ) =>
      layoutIssueMarkers(graph, issues, {
        pageId,
        // As if every character were 6 px wide, whatever the font.
        measureText: (text) => 6 * text.length,
        view: { ...SEEN, ...view },
        ...more
      })
  }
}

describe('a layer with an issue has a mark', () => {
  test('just off its top right corner, which can be clicked', () => {
    const { frame, mark } = openPage()
    const card = frame([100, 200, 120, 80])
    const marks = mark([warn(card)])

    expect(marks).toMatchObject([{ anchor: { x: 220, y: 200 }, rect: at([224, 180, 16, 16]) }])
    expect(hitTestIssueMarkers(marks, 232, 188)).toBe(marks[0])
    expect(hitTestIssueMarkers(marks, 200, 188)).toBeNull()
  })

  test('at the corner of the part that its frame does not hide', () => {
    const { frame, mark } = openPage()
    const { id } = frame([100, 100, 200, 200], { clipsContent: true })
    const cut = frame([150, 100, 100, 50], {}, id)
    const gone = frame([300, 0, 50, 50], {}, id)

    expect(mark([warn(gone), warn(cut)])).toMatchObject([
      { nodeIds: [cut.id], anchor: { x: 300, y: 200 } }
    ])
  })

  test('on a frame around it when it is too small to see', () => {
    const { frame, mark } = openPage()
    const card = frame([0, 100, 400, 300])
    const dot = frame([20, 20, 40, 40], {}, card.id)

    expect(mark([warn(dot)], { view: { zoom: 0.25 } })).toMatchObject([
      { nodeIds: [dot.id], anchor: { x: 100, y: 25 } }
    ])
  })

  test('that stays in the window, clear of the rulers', () => {
    const { frame, mark } = openPage()
    const wide = frame([10, 10, 1000, 100])
    const [{ rect }] = mark([warn(wide)], { view: { insetTop: 20, insetLeft: 20 } })
    expect(rect).toEqual(at([780, 24, 16, 16]))
  })

  test('as wide as the number of its issues needs', () => {
    const { frame, mark } = openPage()
    expect(mark([warn(frame([300, 300, 100, 100]), 120)])[0].rect.width).toBe(28)
  })

  test('that counts those it would cover, and tells the worst', () => {
    const { frame, mark } = openPage()
    const card = frame([100, 100, 200, 200])
    const corner = frame([100, 0, 100, 50], {}, card.id)
    const apart = frame([500, 400, 50, 50])

    expect(mark([warn(card, 2), fail(corner), warn(apart)])).toMatchObject([
      { key: corner.id, nodeIds: [corner.id, card.id], severity: 'error', count: 3 },
      { nodeIds: [apart.id], severity: 'warning', count: 1 }
    ])
  })
})

describe('a layer has no mark', () => {
  test('where it does not show', () => {
    const { graph, frame, mark } = openPage()
    const hidden = frame([0, 0, 100, 100], { visible: false })
    const inHidden = frame([0, 0, 40, 40], {}, hidden.id)
    const elsewhere = frame([0, 0, 100, 100], {}, graph.addPage('Another').id)
    expect(mark([hidden, inHidden, elsewhere].map((layer) => warn(layer)))).toEqual([])
  })

  test('while it is being edited', () => {
    const { frame, mark } = openPage()
    const [edited, other] = [frame([0, 100, 100, 20]), frame([300, 300, 100, 100])]
    const marks = mark([warn(edited), warn(other)], { suppressedIds: new Set([edited.id]) })
    expect(marks.map(({ key }) => key)).toEqual([other.id])
  })
})

describe('an issue out of the window has a pin', () => {
  test('on the edge it is behind', () => {
    const { frame, mark } = openPage()
    const left = frame([-500, 250, 100, 100])
    expect(mark([warn(left)])).toMatchObject([
      { key: `edge:${left.id}`, direction: { x: -1, y: 0 }, rect: at([12, 292, 16, 16]) }
    ])
  })

  test('in a corner when it is that way', () => {
    const { frame, mark } = openPage()
    const [{ rect, direction }] = mark([warn(frame([4380, -2720, 40, 40]))])
    expect(rect).toEqual(at([772, 12, 16, 16]))
    expect([direction?.x, direction?.y].map((part) => Math.sign(part ?? 0))).toEqual([1, -1])
  })

  test('with the others that way, which leads to the worst rather than the nearest', () => {
    const { frame, mark } = openPage()
    const near = frame([900, 280, 40, 40])
    const far = frame([2000, 300, 40, 40])
    const [pin, ...others] = mark([warn(near), fail(far)])

    expect(others).toEqual([])
    expect(pin).toMatchObject({ nodeIds: [far.id, near.id], severity: 'error', count: 2 })
  })

  test('beside what floats over that edge', () => {
    const { frame, mark } = openPage()
    const below = frame([380, 1200, 40, 40])
    const obstacles = [at([350, 560, 100, 40])]
    expect(mark([warn(below)], { obstacles })[0].rect).toEqual(at([332, 572, 16, 16]))
  })
})
