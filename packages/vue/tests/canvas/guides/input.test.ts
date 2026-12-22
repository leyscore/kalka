import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages, type Point, type Sketch } from '#vue-tests/shared/input/stage'
import { ref } from 'vue'

import type { Fill } from '@kalka/scene-graph'

import { createGuideInput, selectedTopLevelGuideFrameId } from '#vue/canvas/guides/input'
import type { DragState } from '#vue/shared/input/types'

afterEach(strikeStages)

const white: Fill = { type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }

interface Options {
  frames: Record<string, Sketch>
  rulersShown: boolean
}

/** A canvas 500 wide and high with its rulers, whose axes are those of the page. */
function canvas({ frames = {}, rulersShown = true }: Partial<Options> = {}) {
  const s = setStage(frames)
  const { editor, page } = s
  Object.assign(editor.state, { showRulers: true })
  const drags: DragState[] = []
  const input = createGuideInput({
    canvasRef: ref({ clientWidth: 500, clientHeight: 500 } as HTMLCanvasElement),
    editor,
    canvasToLocal(x, y, id) {
      const at = editor.graph.getAbsolutePosition(id)
      return { lx: x - at.x, ly: y - at.y }
    },
    setDrag: (drag) => drags.push(drag),
    setCursor: () => undefined,
    rulersShown: () => rulersShown
  })
  return {
    ...s,
    input,
    drags,
    /** The guides of the page, or of a frame. */
    guides: (id = page) => editor.graph.getNode(id)?.guides,
    preview: () => editor.state.guides.preview,
    /** The drag of the guide under a press. */
    pressed() {
      const drag = drags.at(-1)
      if (drag?.type !== 'guide') throw new Error('The press picked up no guide')
      const move = ([x, y]: Point, measured?: { frameId: string; deep: boolean }) =>
        input.handleMove(drag, x, y, x, y, measured)
      return { drag, move, release: () => input.finish(drag) }
    }
  }
}

describe('a guide pulled out of a ruler', () => {
  test('is shown as it moves, and added on release', () => {
    const { input, guides, preview, pressed } = canvas()
    expect(input.tryStartFromRuler(100, 5, 100, 5)).toBe(true)
    const { move, release } = pressed()
    move([100, 40])
    expect(preview()).toMatchObject({ axis: 'y', position: 40 })
    expect(guides()).toEqual([])
    release()
    expect(guides()).toMatchObject([{ axis: 'y', position: 40 }])
  })

  test('is not added by a mere click', () => {
    const { input, guides, pressed } = canvas()
    input.tryStartFromRuler(100, 5, 100, 5)
    pressed().release()
    expect(guides()).toEqual([])
  })

  test('goes to the selected frame that it is measured in, not to a frame inside', () => {
    const { editor, input, id, select, guides, preview, pressed } = canvas({
      frames: {
        outer: [
          'FRAME',
          [100, 100, 300, 200],
          {},
          { inner: ['FRAME', [40, 30, 100, 80], { fills: [white] }] }
        ]
      }
    })
    select('outer')
    const outer = id('outer')
    expect(selectedTopLevelGuideFrameId(editor)).toBe(outer)

    input.tryStartFromRuler(100, 5, 100, 5)
    const { drag, move, release } = pressed()
    move([200, 200])
    expect(drag.ownerId).toBe(id('inner'))
    move([200, 200], { frameId: outer, deep: false })
    expect(drag).toMatchObject({ ownerId: outer, position: 100 })
    expect(preview()?.ownerId).toBe(outer)
    release()
    expect(guides(outer)).toHaveLength(1)
    expect(guides(id('inner'))).toEqual([])
  })
})

describe('a guide dragged with Option', () => {
  function pressGuide() {
    const s = canvas()
    const id = s.editor.addGuide(s.page, 'x', 40)
    if (!id) throw new Error('No guide was added')
    expect(s.input.tryStartExisting(40, 100, true)).toBe(true)
    return { ...s, ...s.pressed(), guide: { id, axis: 'x' as const, position: 40 } }
  }

  test('stays, and leaves a copy where it is let go', () => {
    const { move, release, guides, preview, guide } = pressGuide()
    move([80, 100])
    expect(preview()?.source).toBeUndefined()
    release()
    expect(guides()).toMatchObject([guide, { axis: 'x', position: 80 }])
    expect(guides()?.[1].id).not.toBe(guide.id)
  })

  test('stays when the copy is thrown on the ruler', () => {
    const { move, release, guides, guide } = pressGuide()
    move([5, 100])
    release()
    expect(guides()).toEqual([guide])
  })
})

describe('the edges of the canvas', () => {
  test('are those of the rulers, before any guide that crosses them', () => {
    const { editor, page, input } = canvas()
    editor.addGuide(page, 'x', 100)
    expect(input.updateHover(100, 5)).toBe('ns-resize')
    expect(editor.state.guides.hovered).toBeNull()
  })

  test('are plain canvas while the rulers are hidden', () => {
    const { input, drags } = canvas({ rulersShown: false })
    expect(input.updateHover(100, 5)).toBeNull()
    expect(input.tryStartFromRuler(100, 5, 100, 5)).toBe(false)
    expect(drags).toEqual([])
  })
})
