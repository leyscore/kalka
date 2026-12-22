import { renderTree } from '@kalka/core/design-jsx'
import { Component, Frame, Instance, Text } from '@kalka/design-jsx'
import type { SceneGraph } from '@kalka/scene-graph'

const NOTE =
  'The blue feels right. Give the date a little more room at the bottom, and keep the quieter version for the print edition.'

/** A note 280 wide with its message in a property, for instances to be narrower than it. */
const noteCard = () => {
  const message = { id: 'message', name: 'Message', defaultValue: 'A short note.' }
  const text = Text({
    name: 'Message',
    w: 'fill',
    font: 'Inter',
    size: 14,
    lineHeight: 20,
    color: '#252A31',
    propertyRefs: [{ propertyId: message.id, field: 'TEXT' }],
    children: message.defaultValue
  })
  return Component({
    name: 'Note',
    flex: 'col',
    w: 280,
    h: 'hug',
    p: 16,
    rounded: 10,
    bg: '#FFFFFF',
    properties: [{ ...message, type: 'TEXT' }],
    children: text
  })
}

/** A column with a label over an instance of the note that fills its width. */
const column = (width: number, noteId: string) => {
  const label = Text({
    font: 'Inter',
    size: 12,
    color: '#626975',
    children: `${width}px container`
  })
  const note = Instance({ of: noteId, w: 'fill', properties: { message: NOTE } })
  return Frame({
    name: `Container ${width}`,
    flex: 'col',
    w: width,
    h: 'hug',
    gap: 12,
    children: [label, note]
  })
}

/** Two columns, as wide as the note and narrower, on the page `parentId`. */
export async function createInstanceSizingScene(graph: SceneGraph, parentId: string) {
  const library = graph.addPage('Sizing component')
  const { id: componentId } = await renderTree(graph, noteCard(), { parentId: library.id })
  const board = Frame({
    name: 'Instance sizing',
    flex: 'row',
    w: 'hug',
    h: 'hug',
    gap: 32,
    p: 32,
    bg: '#E9E7E2',
    children: [column(280, componentId), column(220, componentId)]
  })
  const { id: boardId } = await renderTree(graph, board, { parentId })
  graph.syncInstances(componentId)
  return { boardId, componentId }
}
