import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages } from '#vue-tests/shared/input/stage'

import {
  createSceneGeometry,
  rotationHandleLayout,
  selectionHandleRect,
  type SceneGeometry
} from '@kalka/core/geometry'

import {
  canvasToLocalPoint,
  isOnRotationHandle,
  resizeHandleAt,
  rotatingCornerAt
} from '#vue/shared/input/geometry'

afterEach(strikeStages)

const ZOOM = 2
const SPOT = { x: 35, y: 22 }

describe.each([
  [false, false],
  [true, false],
  [false, true],
  [true, true]
])('a frame turned in a turned section, mirrored across %p and down %p', (flipX, flipY) => {
  const turned = () => {
    const s = setStage({
      section: [
        'SECTION',
        [140, 140, 500, 350],
        { rotation: 25, flipX },
        { frame: ['FRAME', [100, 100, 220, 120], { rotation: -55, flipY }] }
      ]
    })
    const frame = s.layer('frame')
    /** Where a point of the canvas is in the frame, to compare with where it was drawn from. */
    const inFrame = (geometry: SceneGeometry) => {
      const { x, y } = geometry.toWorld(frame, SPOT)
      const { lx, ly } = canvasToLocalPoint(x, y, frame.id, s.editor)
      return { x: lx, y: ly }
    }
    return { ...s, frame, inFrame }
  }
  const spot = { x: expect.closeTo(SPOT.x, 9), y: expect.closeTo(SPOT.y, 9) }

  test('is caught by the handles where they are drawn', () => {
    const { editor, frame, inFrame } = turned()
    const geometry = createSceneGeometry(editor.graph)
    const handles = geometry.handles(frame, selectionHandleRect(frame))
    for (const [name, at] of Object.entries(handles))
      expect<string | undefined>(resizeHandleAt(at, frame, geometry, ZOOM)?.handle).toBe(name)

    // The handle that turns it sticks out of the edge that is on top, 12 pixels away.
    const { edge, handle } = rotationHandleLayout(frame, geometry, ZOOM)
    expect([edge.y, handle.y]).toEqual(flipY ? [120, 132] : [0, -12])
    const at = geometry.toWorld(frame, handle)
    expect(isOnRotationHandle(at, frame, geometry, ZOOM)).toBe(true)
    expect(isOnRotationHandle(handles.n, frame, geometry, ZOOM)).toBe(false)

    // Around a corner it turns too, but only from outside.
    const cornerAt = (side: number) =>
      rotatingCornerAt(geometry.toWorld(frame, { x: side, y: side }), frame, geometry, ZOOM)
    expect([cornerAt(-5), cornerAt(5)]).toEqual(['nw', null])
    expect(inFrame(geometry)).toEqual(spot)
  })

  test('is caught where a turn of its section shows it, until that ends', () => {
    const { editor, id, frame, inFrame } = turned()
    editor.setRotationPreview({ nodeId: id('section'), angle: 75 })
    const shown = createSceneGeometry(editor.graph, editor.state.rotationPreview)
    const { nw } = shown.handles(frame)
    expect(resizeHandleAt(nw, frame, shown, ZOOM)?.handle).toBe('nw')
    const { handle } = rotationHandleLayout(frame, shown, ZOOM)
    expect(isOnRotationHandle(shown.toWorld(frame, handle), frame, shown, ZOOM)).toBe(true)
    expect(inFrame(shown)).toEqual(spot)

    editor.setRotationPreview(null)
    expect(inFrame(createSceneGeometry(editor.graph))).toEqual(spot)
  })
})
