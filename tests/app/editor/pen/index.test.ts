import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import type { VectorNetwork } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import { createPenActions } from '@/app/editor/pen'

const STILL: Vector = { x: 0, y: 0 }
const [LEFT, RIGHT]: Vector[] = [
  { x: -5, y: 0 },
  { x: 5, y: 0 }
]

/** A path through points 10 apart: 0 to 1, then 1 to 2, the last one stored backwards. */
const path: VectorNetwork = {
  vertices: [0, 10, 20].map((x) => ({ x, y: 0 })),
  segments: [
    { start: 2, end: 1, tangentStart: LEFT, tangentEnd: RIGHT },
    { start: 0, end: 1, tangentStart: STILL, tangentEnd: STILL }
  ],
  regions: []
}

function setup(placed: { x?: number; y?: number; rotation?: number } = {}) {
  const editor = createEditor()
  const { graph, state } = editor
  const line = graph.createNode('VECTOR', state.currentPageId, {
    width: 20,
    height: 20,
    vectorNetwork: path,
    ...placed
  })
  editor.select([line.id])
  return { editor, state, line, pen: createPenActions(editor, state) }
}

describe('going on with a path', () => {
  test('the pen has it as if it had just drawn it up to that end', () => {
    const { editor, state, line, pen } = setup({ x: 100, y: 50 })
    pen.penResumeFromEndpoint(line.id, 2)
    expect(state.penState).toMatchObject({
      resumed: { id: line.id },
      vertices: [
        { x: 100, y: 50 },
        { x: 110, y: 50 },
        { x: 120, y: 50 }
      ],
      segments: [
        { start: 0, end: 1, tangentStart: STILL, tangentEnd: STILL },
        { start: 1, end: 2, tangentStart: RIGHT, tangentEnd: LEFT }
      ]
    })
    expect(state.activeTool).toBe('PEN')
    expect(state.selectedIds.size).toBe(0)
    expect(editor.graph.getNode(line.id)).toBeUndefined()
  })

  test('from its other end, it is drawn the other way round', () => {
    const { state, line, pen } = setup()
    pen.penResumeFromEndpoint(line.id, 0)
    expect(state.penState?.vertices.map(({ x }) => x)).toEqual([20, 10, 0])
    expect(state.penState?.segments[0]).toMatchObject({ tangentStart: LEFT, tangentEnd: RIGHT })
  })

  test('a turned layer stays where it is seen', () => {
    const { state, line, pen } = setup({ x: 100, y: 50, rotation: 90 })
    pen.penResumeFromEndpoint(line.id, 2)
    // A quarter turn around the middle of the layer, at 110, 60.
    const points = state.penState?.vertices.map(({ x, y }) => `${x.toFixed(0)}, ${y.toFixed(0)}`)
    expect(points).toEqual(['120, 50', '120, 60', '120, 70'])
  })

  test('only a path can be gone on with', () => {
    const { editor, state, pen } = setup()
    const box = editor.graph.createNode('RECTANGLE', state.currentPageId)
    for (const id of [box.id, 'gone']) pen.penResumeFromEndpoint(id, 0)
    expect(state.penState).toBeNull()
    expect(editor.graph.getNode(box.id)).toBeDefined()
  })
})

describe('picking another tool while drawing', () => {
  test.each([
    ['HAND', true],
    ['PEN', true],
    ['SELECT', false],
    ['FRAME', false]
  ] as const)('%s: still drawing? %p', (tool, isDrawing) => {
    const { editor, state, line, pen } = setup()
    pen.penResumeFromEndpoint(line.id, 2)
    pen.setTool(tool)
    expect(state.activeTool).toBe(tool)
    expect(state.penState !== null).toBe(isDrawing)
    // What was drawn becomes a layer once it is finished.
    expect(editor.graph.getChildren(state.currentPageId)).toHaveLength(isDrawing ? 0 : 1)
  })
})
