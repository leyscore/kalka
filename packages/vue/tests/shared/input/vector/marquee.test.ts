import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages, type Point } from '#vue-tests/shared/input/stage'
import { ref } from 'vue'

import { vectorHandleId } from '@kalka/core/vector'

import { createGestureSession } from '#vue/canvas/gestures/session'
import { createGestures } from '#vue/canvas/gestures/table'
import { createGuideInput } from '#vue/canvas/guides/input'
import { createLinkPan } from '#vue/canvas/prototype-link'
import { createScreenArrowInput } from '#vue/canvas/screen-arrows/input'
import { handleNodeEditDown } from '#vue/shared/input/vector'
import type { NodeEditState } from '#vue/shared/input/vector/state'

afterEach(strikeStages)

const CORNERS: Point[] = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100]
]
/** The handle that bends the first side of the square, out of its first corner. */
const HANDLE = vectorHandleId(0, 'tangentStart')
const none = { x: 0, y: 0 }
const noKeys = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false } as MouseEvent

/** An open square path with these points and handles selected, and a pointer over it. */
function openSquare({ points = [], handles = [], zoom = 1 }: Partial<Selected> = {}) {
  const { editor, id, select } = setStage({ path: ['VECTOR', [0, 0, 100, 100]] })
  select('path')
  editor.state.zoom = zoom
  const path: NodeEditState = {
    nodeId: id('path'),
    vertices: CORNERS.map(([x, y]) => ({ x, y })),
    segments: CORNERS.map((_, start) => ({
      start,
      end: (start + 1) % CORNERS.length,
      tangentStart: start === 0 ? { x: 30, y: 30 } : none,
      tangentEnd: none
    })),
    selectedVertexIndices: new Set(points),
    selectedHandles: new Set(handles),
    hoveredHandleInfo: null
  }
  const steps: string[] = []
  Object.assign(editor.state, { nodeEditState: path })
  const close = () => Object.assign(editor.state, { nodeEditState: null })
  // What the app adds to an editor to edit paths, as far as a press and a release ask for it.
  Object.assign(editor, {
    exitNodeEditMode(commit: boolean) {
      steps.push(commit ? 'left with its edits' : 'left')
      close()
    },
    nodeEditPushHistory: () => steps.push('remembered'),
    commitNodeEditChanges: () => steps.push('written'),
    nodeEditSelectVertex(index: number, adds: boolean) {
      path.selectedVertexIndices = new Set(adds ? [...path.selectedVertexIndices, index] : [index])
    }
  })

  const canvasRef = ref<HTMLCanvasElement | null>(null)
  const guides = createGuideInput({
    canvasRef,
    editor,
    canvasToLocal: (lx, ly) => ({ lx, ly }),
    setDrag: () => undefined,
    setCursor: () => undefined
  })
  const linkPan = createLinkPan(editor, canvasRef)
  const nothing = () => null
  const arrows = createScreenArrowInput({
    editor,
    hitFns: {
      hitTestInScope: nothing,
      isInsideContainerBounds: () => false,
      hitTestSectionTitle: nothing,
      hitTestComponentLabel: nothing,
      hitTestFrameTitle: nothing
    },
    setDrag: () => undefined
  })
  const gestures = createGestures({ editor, guides, linkPan, arrows, spaceHeld: ref(false) })
  const session = createGestureSession(editor, () => gestures)

  return {
    editor,
    path,
    steps,
    session,
    close,
    press: ([x, y]: Point, keys: Partial<typeof noKeys> = {}) =>
      handleNodeEditDown({ ...noKeys, ...keys }, x, y, editor, session.start),
    move: ([cx, cy]: Point) =>
      session.move({ cx, cy, sx: cx * zoom, sy: cy * zoom, event: noKeys }),
    isOpen: () => 'nodeEditState' in editor.state && editor.state.nodeEditState !== null,
    selected: (): Omit<Selected, 'zoom'> => ({
      points: [...path.selectedVertexIndices].sort(),
      handles: [...path.selectedHandles]
    })
  }
}

interface Selected {
  points: number[]
  handles: number[]
  zoom: number
}

describe('a drag from an empty spot of an open path', () => {
  test.each([
    { way: 'down and right', from: [-20, -20], to: [120, 50], back: [50, 50], left: [0] },
    { way: 'up and left', from: [120, 50], to: [-20, -20], back: [50, -20], left: [1] },
    { way: 'down and left', from: [120, -20], to: [-20, 50], back: [50, 50], left: [1] }
  ] satisfies { way: string; from: Point; to: Point; back: Point; left: number[] }[])(
    'selects the points in its box as it grows and shrinks, going $way',
    ({ from, to, back, left }) => {
      for (const zoom of [0.5, 1, 4]) {
        const { editor, press, move, selected, isOpen, session } = openSquare({ zoom })
        const layers = new Set(editor.state.selectedIds)
        press(from)
        move(to)
        expect(editor.state.marquee).toEqual({ x: -20, y: -20, width: 140, height: 70 })
        expect(selected().points).toEqual([0, 1])
        move(back)
        expect(selected().points).toEqual(left)
        session.release()
        expect(editor.state.marquee).toBeNull()
        expect(selected().points).toEqual(left)
        expect(isOpen()).toBe(true)
        expect(editor.state.selectedIds).toEqual(layers)
      }
    }
  )

  test('takes the points on the very edge of its box', () => {
    const { press, move, selected } = openSquare()
    press([-20, -20])
    move([100, 0])
    expect(selected().points).toEqual([0, 1])
  })

  test('replaces the selected points and handles, by nothing when the box is empty', () => {
    const { press, move, selected } = openSquare({ points: [3], handles: [HANDLE] })
    press([150, 20])
    move([200, 60])
    expect(selected()).toEqual({ points: [], handles: [] })
  })

  test('with Shift, adds to what was selected and takes none of it out', () => {
    const { press, move, selected } = openSquare({ points: [0, 3], handles: [HANDLE] })
    press([-20, -20], { shiftKey: true })
    move([120, 50])
    expect(selected()).toEqual({ points: [0, 1, 3], handles: [HANDLE] })
    move([50, 50])
    expect(selected()).toEqual({ points: [0, 3], handles: [HANDLE] })
  })

  test('changes no shape and leaves nothing to undo', () => {
    const { editor, path, press, move, session, steps } = openSquare()
    const { vertices, segments } = structuredClone(path)
    press([-20, -20])
    move([120, 50])
    session.release()
    expect({ vertices: path.vertices, segments: path.segments }).toEqual({ vertices, segments })
    expect(steps).toEqual([])
    expect(editor.undo.canUndo).toBe(false)
  })

  test('starts at three pixels on screen, whatever the zoom', () => {
    const { editor, press, move, selected } = openSquare({ points: [3], zoom: 4 })
    press([50, 20])
    move([50.5, 20])
    expect(editor.state.marquee).toBeNull()
    expect(selected().points).toEqual([3])
    move([50.75, 20])
    expect(editor.state.marquee).not.toBeNull()
  })

  test('stays a drag when it comes back to where it began', () => {
    const { press, move, session, isOpen } = openSquare()
    press([-20, -20])
    move([50, 50])
    move([-20, -20])
    session.release()
    expect(isOpen()).toBe(true)
  })
})

test('a click on an empty spot leaves the path with its edits once the button is up', () => {
  const { press, move, session, steps, isOpen } = openSquare()
  press([150, 20])
  move([151, 21])
  expect(isOpen()).toBe(true)
  session.release()
  expect(isOpen()).toBe(false)
  expect(steps).toEqual(['left with its edits'])
})

test('Escape takes the box away and brings back what was selected', () => {
  const before = { points: [3], handles: [HANDLE] }
  const { editor, press, move, session, selected, isOpen } = openSquare(before)
  press([-20, -20])
  move([120, 50])
  expect(session.escapes()).toBe(true)
  session.cancel()
  expect(editor.state.marquee).toBeNull()
  expect(selected()).toEqual(before)
  expect(isOpen()).toBe(true)
})

test('Escape before the pointer moved keeps the path open once the button is up', () => {
  const { press, session, selected, isOpen } = openSquare({ points: [3] })
  press([150, 20])
  session.cancel()
  session.release()
  expect(isOpen()).toBe(true)
  expect(selected().points).toEqual([3])
})

test('another press during the drag takes the box away', () => {
  const { editor, press, move, session, selected, isOpen } = openSquare({ points: [3] })
  press([-20, -20])
  move([120, 50])
  expect(editor.state.exclusiveDrag).toBe(true)
  session.start({ type: 'pan', origin: { x: 0, y: 0 } })
  expect(editor.state.exclusiveDrag).toBe(false)
  expect(editor.state.marquee).toBeNull()
  expect(selected().points).toEqual([3])
  session.release()
  expect(editor.state.exclusiveDrag).toBe(false)
  expect(isOpen()).toBe(true)
})

test('what an undo during the drag took out of the path is not selected again', () => {
  const { path, press, move, session, selected } = openSquare({ points: [0, 3] })
  press([-20, -20], { shiftKey: true })
  move([50, 50])
  path.vertices.length = 3
  move([120, 50])
  expect(selected().points).toEqual([0, 1])
  session.cancel()
  expect(selected().points).toEqual([0])
})

test.each(['release', 'cancel'] as const)('a path that closes under the box: %s', (end) => {
  const { editor, press, move, session, close } = openSquare()
  press([-20, -20])
  move([120, 50])
  expect(editor.state.marquee).not.toBeNull()
  close()
  move([130, 60])
  expect(editor.state.marquee).toBeNull()
  session[end]()
  expect(editor.state.marquee).toBeNull()
})

describe('a press on the path itself', () => {
  test('on one of several selected points moves them all', () => {
    const { path, press, move, session } = openSquare()
    press([-20, -20])
    move([120, 50])
    session.release()
    press([0, 0])
    expect(session.type.value).toBe('edit-node')
    move([10, 0])
    expect(path.vertices.map(({ x }) => x)).toEqual([10, 110, 100, 0])
  })

  test('on a handle pulls it, and with Cmd on a point bends it', () => {
    const { press, session } = openSquare({ points: [0] })
    press([30, 30])
    expect(session.type.value).toBe('edit-handle')
    session.cancel()
    press([100, 0], { metaKey: true })
    expect(session.type.value).toBe('bend-handle')
  })
})
