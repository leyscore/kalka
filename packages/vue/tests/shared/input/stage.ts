import { createEditor, type Editor } from '@kalka/core/editor'
import type { NodeType, SceneNode } from '@kalka/scene-graph'

import { handleMoveMove, handleMoveUp, type MoveModifiers } from '#vue/shared/input/move'
import { createSelectionMoveDrag } from '#vue/shared/input/select/move'
import type { DragMove } from '#vue/shared/input/types'

export type Point = [x: number, y: number]

/** A layer to put on a stage: its type, its box, what sets it apart, and the layers it holds. */
export type Sketch = [
  type: NodeType,
  box: [x: number, y: number, width: number, height: number],
  props?: Partial<SceneNode>,
  holds?: Record<string, Sketch>
]

export interface DragOptions extends MoveModifiers {
  /** Option is held: copies of the layers move. */
  copy?: boolean
  /** Changes the drag between the press and the first move. */
  pressed?: (move: DragMove) => void
}

export type Stage = ReturnType<typeof setStage>

const open = new Set<Editor>()

/** Closes the editors of a test. Call it after each. */
export function strikeStages() {
  for (const editor of open) editor.dispose()
  open.clear()
}

/**
 * An editor whose page holds the sketched layers, found by the names of the sketch. Drags replay
 * what pointer input does, and `outline` tells in one line which layer holds which.
 */
export function setStage(sketches: Record<string, Sketch> = {}) {
  const editor = createEditor()
  open.add(editor)
  const { graph } = editor
  const page = editor.state.currentPageId
  const ids = new Map<string, string>()

  function put(name: string, [type, box, props, holds = {}]: Sketch, parentId = page) {
    const [x, y, width, height] = box
    const { id } = graph.createNode(type, parentId, { name, x, y, width, height, ...props })
    ids.set(name, id)
    for (const [child, sketch] of Object.entries(holds)) put(child, sketch, id)
  }
  for (const [name, sketch] of Object.entries(sketches)) put(name, sketch)

  const id = (name: string) => {
    const found = ids.get(name)
    if (!found) throw new Error(`The stage has no layer named ${name}`)
    return found
  }
  const layer = (name: string) => {
    const node = graph.getNode(id(name))
    if (!node) throw new Error(`${name} is gone`)
    return node
  }
  const select = (...names: string[]) => editor.select(names.map(id))

  return {
    editor,
    page,
    put: (name: string, sketch: Sketch) => put(name, sketch),
    id,
    layer,
    select,
    /** Where a layer is on the canvas, whatever holds it. */
    spot(name: string): Point {
      const { x, y } = graph.getAbsolutePosition(id(name))
      return [x, y]
    },
    /** What the page holds from back to front, such as `box frame(title button(label))`. */
    outline(parentId = page): string {
      const names = graph.getChildren(parentId).map((node) => {
        const inside = this.outline(node.id)
        return inside ? `${node.name}(${inside})` : node.name
      })
      return names.join(' ')
    },
    drag(names: string | string[], from: Point, to: Point, options: DragOptions = {}) {
      const { copy = false, pressed, ...keys } = options
      select(...[names].flat())
      const move = createSelectionMoveDrag(...from, ...from, editor, copy)
      if (move.type !== 'move') throw new Error(`The press started a ${move.type}, not a move`)
      pressed?.(move)
      handleMoveMove(move, ...to, ...to, editor, keys)
      handleMoveUp(move, editor)
    }
  }
}
