import { expect } from 'bun:test'

import { createEditor, type Editor, type EditorOptions } from '@kalka/core/editor'
import type { NodeType, SceneNode } from '@kalka/scene-graph'

import { getNodeOrThrow } from './assert'

type Look = Partial<SceneNode>

/** A layer to draw, with what is inside it. */
export interface Drawing {
  type: NodeType
  look: Look
  inside: Drawing[]
}

/** What the stage has: a layer by its name, or a layer and what it contains. */
export type Stack = (string | [name: string, inside: Stack])[]

const drawing =
  (type: NodeType) =>
  (name: string, look: Look = {}, ...inside: Drawing[]): Drawing => ({
    type,
    look: { name, ...look },
    inside
  })

export const box = drawing('RECTANGLE')
export const oval = drawing('ELLIPSE')
export const frame = drawing('FRAME')
export const group = drawing('GROUP')
export const section = drawing('SECTION')
export const words = drawing('TEXT')
export const component = drawing('COMPONENT')

/** `{ x, y, width, height }`, in the order they are read out loud. */
export const at = (x: number, y: number, width = 10, height = 10) => ({ x, y, width, height })

/** An editor whose first page has these layers, each called by its name. */
export function stage(drawings: Drawing[], options?: EditorOptions) {
  const editor: Editor = createEditor(options)
  const page = editor.state.currentPageId
  const ids = new Map<string, string>()

  function draw({ type, look, inside }: Drawing, parentId: string): void {
    const { id, name } = editor.graph.createNode(type, parentId, look)
    ids.set(name, id)
    for (const child of inside) draw(child, id)
  }
  for (const each of drawings) draw(each, page)

  const id = (name: string): string => ids.get(name) ?? `no layer was drawn as ${name}`
  const layer = (name: string): SceneNode => getNodeOrThrow(editor.graph, id(name))
  const stack = (parentId = page): Stack =>
    editor.graph
      .getChildren(parentId)
      .map((node) => (node.childIds.length > 0 ? [node.name, stack(node.id)] : node.name))

  return {
    editor,
    page,
    id,
    layer,
    stack,
    ids: (...names: string[]) => names.map(id),
    select: (...names: string[]) => editor.select(names.map(id)),
    /** The names of the selected layers, in the order they are drawn on the page. */
    selected: () => [...editor.state.selectedIds].map((each) => editor.graph.getNode(each)?.name),
    /** The one selected layer. */
    result: () => {
      const [only = 'nothing is selected', ...others] = editor.state.selectedIds
      expect(others).toEqual([])
      return getNodeOrThrow(editor.graph, only)
    },
    /** An instance of a component on the page, or in one of the layers, called by a name. */
    place(of: string, name: string, into?: string, look: Look = {}): SceneNode {
      const placed = editor.graph.createInstance(id(of), into ? id(into) : page, { ...look, name })
      ids.set(name, placed?.id ?? `${of} is no component`)
      return layer(name)
    },
    /** One field of each of these layers. */
    each: <Field extends keyof SceneNode>(field: Field, ...names: string[]) =>
      names.map((name) => layer(name)[field])
  }
}

/** Does something that undo has to take back in one step, and redo has to do again. */
export function doAndUndo<Seen>(editor: Editor, look: () => Seen, act: () => void): Seen {
  const before = structuredClone(look())
  act()
  const after = structuredClone(look())
  expect(after).not.toEqual(before)
  editor.undoAction()
  expect(look()).toEqual(before)
  editor.redoAction()
  expect(look()).toEqual(after)
  return after
}
