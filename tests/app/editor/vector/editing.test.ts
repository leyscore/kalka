import { describe, expect, test } from 'bun:test'

import { zip } from 'es-toolkit'

import { createEditor } from '@kalka/core/editor'
import { regenerateFillGeometry } from '@kalka/core/vector'
import {
  SceneGraph,
  transformVectorNetwork,
  type SceneNode,
  type VectorNetwork
} from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import type { Vector } from '@kalka/scene-graph/primitives'

import { createVectorEditHistoryActions } from '@/app/editor/vector/history'
import { createVectorEditLifecycle } from '@/app/editor/vector/lifecycle'
import type { VectorEditState } from '@/app/editor/vector/types'

import { expectDefined, getNodeOrThrow } from '#tests/helpers/assert'
import { asDouble } from '#tests/helpers/doubles'

const NONE: Vector = { x: 0, y: 0 }

/** A flag 100 wide and 50 high, whose top side is curved. */
const FLAG: VectorNetwork = {
  vertices: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 50 },
    { x: 0, y: 50 }
  ],
  segments: [0, 1, 2, 3].map((start) => ({
    start,
    end: (start + 1) % 4,
    tangentStart: start === 0 ? { x: 20, y: 10 } : NONE,
    tangentEnd: start === 0 ? { x: -20, y: 0 } : NONE
  })),
  regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] }]
}

/** A document with the flag in a frame, its path opened. */
function openFlag({ frame = 0, flag = 0 } = {}, layer: Partial<SceneNode> = {}) {
  const editor = createEditor()
  const place = { x: 300, y: 200, width: 400, height: 300, rotation: frame }
  const { id: parentId } = editor.graph.createNode('FRAME', editor.state.currentPageId, place)
  const { id } = editor.graph.createNode('VECTOR', parentId, {
    x: 40,
    y: 60,
    rotation: flag,
    vectorNetwork: structuredClone(FLAG),
    width: 100,
    height: 50,
    ...layer
  })
  const state = asDouble<VectorEditState>({ nodeEditState: null })
  const path = createVectorEditLifecycle(editor, state)
  path.enterNodeEditMode(id)
  return {
    editor,
    id,
    path,
    layer: () => getNodeOrThrow(editor.graph, id),
    session: () => expectDefined(state.nodeEditState, 'the open path'),
    isOpen: () => state.nodeEditState !== null,
    history: createVectorEditHistoryActions(editor, state)
  }
}

/** Where the points of a layer's path are on the page. */
function pointsOnPage({ editor, layer }: ReturnType<typeof openFlag>): Vector[] {
  const node = layer()
  const network = expectDefined(node.vectorNetwork, 'the path')
  return transformVectorNetwork(getWorldMatrix(node, editor.graph), network).vertices
}

function expectSamePlaces(actual: readonly Vector[], expected: readonly Vector[]) {
  expect(actual).toHaveLength(expected.length)
  for (const [one, other] of zip(actual, expected)) {
    expect(one.x).toBeCloseTo(other.x, 5)
    expect(one.y).toBeCloseTo(other.y, 5)
  }
}

describe('a path open on the page', () => {
  test('is where its layer is seen, in a turned layer of a turned frame', () => {
    const flag = openFlag({ frame: 30, flag: 20 })
    expectSamePlaces(flag.session().vertices, pointsOnPage(flag))
  })

  test('has its handles turned with it', () => {
    const { tangentStart } = openFlag({ flag: 90 }).session().segments[0]
    expectSamePlaces([tangentStart], [{ x: -10, y: 20 }])
  })

  test('closed as it was opened changes nothing, and adds nothing to undo', () => {
    const flag = openFlag({ frame: 30, flag: 20 })
    const before = structuredClone(flag.layer().vectorNetwork)
    flag.path.exitNodeEditMode(true)
    expect(flag.isOpen()).toBe(false)
    expect(flag.layer()).toMatchObject({ x: 40, y: 60, width: 100, height: 50 })
    expect(flag.layer().vectorNetwork).toEqual(before)
    expect(flag.editor.undo.canUndo).toBe(false)
  })

  test('moves one point without the others', () => {
    const flag = openFlag({ frame: 30, flag: 20 })
    const places = pointsOnPage(flag)
    const [, corner] = flag.session().vertices
    places[1] = { x: corner.x + 25, y: corner.y - 15 }
    Object.assign(corner, places[1])
    flag.path.exitNodeEditMode(true)

    expectSamePlaces(pointsOnPage(flag), places)
    // The box is fitted again: the leftmost and topmost points are on its sides.
    const { rotation, vectorNetwork } = flag.layer()
    const { vertices } = expectDefined(vectorNetwork)
    expect(rotation).toBe(20)
    expect(Math.min(...vertices.map(({ x }) => x))).toBeCloseTo(0, 5)
    expect(Math.min(...vertices.map(({ y }) => y))).toBeCloseTo(0, 5)
  })

  test('is put back as it was when it is left without keeping', () => {
    const flag = openFlag({ flag: 20 })
    const places = pointsOnPage(flag)
    flag.session().vertices[2].x += 70
    flag.path.exitNodeEditMode(false)
    expectSamePlaces(pointsOnPage(flag), places)
    expect(flag.editor.undo.canUndo).toBe(false)
  })

  test('stays open from one drag to the next, each a step to undo', () => {
    const flag = openFlag()
    const session = flag.session()
    const drag = (to: Vector) => {
      Object.assign(session.vertices[0], to)
      flag.path.commitNodeEditChanges(session)
      return pointsOnPage(flag)[0]
    }
    expectSamePlaces(
      [drag({ x: 330, y: 250 }), drag({ x: 345, y: 262 })],
      [
        { x: 330, y: 250 },
        { x: 345, y: 262 }
      ]
    )
    // Nothing moved since: closing adds no step.
    flag.path.exitNodeEditMode(true)
    flag.editor.undo.undo()
    expectSamePlaces([pointsOnPage(flag)[0]], [{ x: 330, y: 250 }])
    flag.editor.undo.undo()
    expect(flag.editor.undo.canUndo).toBe(false)
  })

  test('has its fill follow the points, undo and redo included', () => {
    const orange = { type: 'SOLID', color: { r: 1, g: 0.4, b: 0, a: 1 } } as const
    const painted = [{ ...orange, opacity: 1, visible: true }]
    const flag = openFlag(
      {},
      {
        fillGeometry: regenerateFillGeometry(FLAG, [
          { windingRule: 'NONZERO', commandsBlob: new Uint8Array(), fills: painted }
        ])
      }
    )
    const outline = () => flag.layer().fillGeometry[0].commandsBlob.slice()
    const before = outline()
    flag.session().vertices[1].x += 20
    flag.path.exitNodeEditMode(true)
    const after = outline()
    expect(after).not.toEqual(before)
    flag.editor.undo.undo()
    expect(outline()).toEqual(before)
    flag.editor.undo.redo()
    expect(outline()).toEqual(after)
  })

  test('can be of the document that took the place of another', () => {
    const { editor, path, session, isOpen } = openFlag()
    const next = new SceneGraph()
    const box = { width: 100, height: 50, vectorNetwork: FLAG }
    const other = next.createNode('VECTOR', next.getPages()[0].id, box)
    editor.replaceGraph(next)
    expect(isOpen()).toBe(false)
    path.enterNodeEditMode(other.id)
    expect(session().nodeId).toBe(other.id)
  })
})

describe('undo while a path is open', () => {
  function dragging() {
    const { session, history } = openFlag()
    const start = session().vertices[0].x
    return {
      history,
      /** Presses the first point, then moves it, or not. */
      press(distance = 0) {
        history.nodeEditPushHistory()
        const [first, ...others] = session().vertices
        session().vertices = [{ ...first, x: first.x + distance }, ...others]
      },
      moved: () => Math.round(session().vertices[0].x - start)
    }
  }

  test('goes back over the drags and on again', () => {
    const { history, press, moved } = dragging()
    press(50)
    press(7)
    const seen = [
      moved(),
      ...[history.nodeEditUndo, history.nodeEditUndo, history.nodeEditRedo].map((go) => {
        go()
        return moved()
      })
    ]
    expect(seen).toEqual([57, 50, 0, 50])
  })

  test('skips the presses that moved nothing', () => {
    const { history, press, moved } = dragging()
    press(50)
    press()
    press()
    history.nodeEditUndo()
    expect(moved()).toBe(0)
  })

  test('does nothing when there is nothing to go back to', () => {
    const { history, moved } = dragging()
    history.nodeEditUndo()
    history.nodeEditRedo()
    expect(moved()).toBe(0)
  })

  test.each([
    ['a press that moves nothing keeps what redo has', 0, 50],
    ['another drag drops it', -30, -30]
  ])('%s', (_, distance, expected) => {
    const { history, press, moved } = dragging()
    press(50)
    history.nodeEditUndo()
    press(distance)
    history.nodeEditRedo()
    expect(moved()).toBe(expected)
  })
})
