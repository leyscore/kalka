import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { RevealStep } from '@kalka/vue'

/**
 * How a frame of the welcome draws itself when the person arrives on it, as an agent would build
 * it: the stars come out, then each block in reading order, text typing itself, the creatures
 * pixel by pixel. Timings are the welcome's own, slower than an agent's edit, to be watched.
 */

/** Frames whose layers each draw in turn, rather than all at once with their frame. */
const STAGED = new Set([
  'Sky',
  'Content',
  'Hero',
  'Tags',
  'Profile',
  'Portrait',
  'Creature',
  'Who',
  'Chips',
  'Cursor',
  'Designs',
  'Agents',
  'Head',
  'Terminal',
  'Status'
])
/** The rows of a creature: their pixels draw one after another, fast. */
const ROW = /^Row \d+$/

const APPEAR_MS = 460
const STAR_GAP_MS = 14
const PIXEL_GAP_MS = 9
const BLOCK_GAP_MS = 170
const CHAR_MS = 26
const MIN_TYPE_MS = 260
const MAX_TYPE_MS = 1100

function typing(node: SceneNode): number {
  return Math.min(MAX_TYPE_MS, Math.max(MIN_TYPE_MS, node.text.length * CHAR_MS))
}

/** A frame holding only a text, such as a heading: it shows as its text types. */
function soleText(graph: SceneGraph, node: SceneNode): SceneNode | null {
  const children = graph.getChildren(node.id)
  const only = children.length === 1 ? children.at(0) : undefined
  return only?.type === 'TEXT' ? only : null
}

export interface BoardReveal {
  steps: RevealStep[]
  /** Where the drawing is at each moment, for the agent's cursor: a layer and when it starts. */
  path: { id: string; at: number }[]
}

/** Every layer of a frame of the welcome, with when it draws. */
export function planBoardReveal(graph: SceneGraph, boardId: string): BoardReveal {
  const steps: RevealStep[] = []
  const path: { id: string; at: number }[] = []
  const add = (id: string, kind: RevealStep['kind'], delay: number, duration: number) =>
    steps.push({ id, kind, delay: Math.round(delay), duration })

  const draw = (node: SceneNode, at: number, parent: SceneNode | null): number => {
    if (node.type === 'TEXT') {
      const duration = typing(node)
      add(node.id, 'type', at, duration)
      path.push({ id: node.id, at })
      return at + Math.min(duration, 520)
    }
    const text = soleText(graph, node)
    if (text) {
      add(node.id, 'appear', at, APPEAR_MS)
      return draw(text, at, node)
    }
    add(node.id, 'appear', at, APPEAR_MS)
    const children = graph.getChildren(node.id)
    const staged = STAGED.has(node.name) || parent?.name === 'Designs' || parent?.name === 'Agents'
    if (node.name === 'Sky') {
      children.forEach((star, index) => add(star.id, 'appear', at + index * STAR_GAP_MS, 900))
      return at
    }
    if (ROW.test(node.name)) {
      children.forEach((cell, index) => add(cell.id, 'appear', at + index * PIXEL_GAP_MS, 260))
      return at + children.length * PIXEL_GAP_MS
    }
    if (!staged || children.length === 0) {
      path.push({ id: node.id, at })
      return at + BLOCK_GAP_MS
    }
    let next = at + (node.name === 'Content' ? 260 : 90)
    for (const child of children) next = draw(child, next, node)
    return next
  }

  const board = graph.getNode(boardId)
  if (!board) return { steps, path }
  let at = 0
  for (const child of graph.getChildren(boardId)) at = draw(child, at, board)
  return { steps, path }
}

/** The layers a frame shows only once it draws: everything inside it. */
export function boardContent(graph: SceneGraph, boardId: string): string[] {
  return graph.getChildren(boardId).map((child) => child.id)
}
