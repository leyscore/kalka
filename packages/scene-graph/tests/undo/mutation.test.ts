import { expect, test } from 'bun:test'

import { type SceneNode, UndoManager } from '@kalka/scene-graph'

import { at, box, stage } from '../helpers/stage'

type Fields = Partial<SceneNode>

/** Two boxes in the page's corner, and changes to them that can be undone. */
function edited() {
  const s = stage(box('A', at(0, 0)), box('B', at(0, 0)))
  const undo = new UndoManager()
  const entry = (name: string, before: Fields, after: Fields) => ({
    label: `Change ${name}`,
    forward: () => s.graph.updateNode(s.id(name), after),
    inverse: () => s.graph.updateNode(s.id(name), before)
  })
  const change = (...args: Parameters<typeof entry>) => {
    const made = entry(...args)
    made.forward()
    undo.push(made)
  }
  return { undo, layer: s.layer, entry, change }
}

test('undo goes back through the changes one by one, and redo through them again', () => {
  const { undo, layer, change } = edited()
  for (const x of [10, 20, 30]) change('A', { x: x - 10 }, { x })

  const seen = (step: () => unknown) =>
    [1, 2, 3].map(() => {
      step()
      return layer('A').x
    })
  expect(seen(() => undo.undo())).toEqual([20, 10, 0])
  expect(seen(() => undo.redo())).toEqual([10, 20, 30])
})

test('a change made after an undo leaves nothing to redo', () => {
  const { undo, layer, change } = edited()
  change('A', { x: 0 }, { x: 100 })
  change('A', { x: 100 }, { x: 200 })
  undo.undo()
  expect(undo.canRedo).toBe(true)

  change('A', { x: 100 }, { x: 300 })
  expect(undo.canRedo).toBe(false)
  undo.redo()
  expect(layer('A').x).toBe(300)
})

test('undo brings back every field of the last change, and leaves other layers', () => {
  const { undo, layer, change } = edited()
  const corner = at(0, 0)
  change('A', corner, at(50, 75, 200, 300))
  change('B', { x: 0 }, { x: 200 })

  undo.undo()
  expect(layer('A')).toMatchObject(at(50, 75, 200, 300))
  expect(layer('B').x).toBe(0)
  undo.undo()
  expect(layer('A')).toMatchObject(corner)
})

test('changes applied in a batch are undone together, under its name', () => {
  const { undo, layer, entry } = edited()
  undo.beginBatch('Move')
  undo.apply(entry('A', { x: 0 }, { x: 10 }))
  undo.apply(entry('A', { y: 0 }, { y: 20 }))
  undo.commitBatch()
  expect(layer('A')).toMatchObject({ x: 10, y: 20 })
  expect(undo.undoLabel).toBe('Move')

  undo.undo()
  expect(layer('A')).toMatchObject({ x: 0, y: 0 })
  expect(undo.canUndo).toBe(false)
})
