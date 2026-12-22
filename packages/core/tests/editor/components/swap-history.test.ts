import { expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'

/** A button with a text and an icon that are properties, icons to swap to, and an instance of it. */
async function button() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const icon = (name: string) => {
    const { id } = graph.createNode('COMPONENT', page, { name })
    graph.createNode('RECTANGLE', id, { name: `${name} shape` })
    return id
  }
  const [star, moon, sun] = ['Star', 'Moon', 'Sun'].map(icon)
  const main = graph.createNode('COMPONENT', page, { name: 'Button' }).id
  const label = graph.createNode('TEXT', main, { name: 'Label', text: 'Send' })
  const shown = expectDefined(graph.createInstance(star, main), 'the icon')
  const placed = expectDefined(graph.createInstance(main, page), 'the instance').id
  await Promise.resolve()
  const text = editor.exposeComponentProperty(label.id, 'TEXT', 'Label') ?? ''
  const swap = editor.exposeComponentProperty(shown.id, 'INSTANCE_SWAP', 'Icon') ?? ''
  const [, iconOf] = graph.getChildren(placed)
  return {
    editor,
    main,
    shown,
    swap,
    moon,
    sun,
    set: (property: string, value: string) =>
      editor.setInstanceComponentProperty(placed, property, value),
    text,
    drawn: () => graph.getChildren(iconOf.id).map(({ name, opacity }) => [name, opacity])
  }
}

test('an icon still follows its component once a swap of it is undone', async () => {
  const { editor, main, shown, swap, moon, sun, set, drawn } = await button()
  set(swap, moon)
  expect(drawn()).toEqual([['Moon shape', 1]])
  editor.undoAction()
  expect(drawn()).toEqual([['Star shape', 1]])

  editor.graph.updateNode(shown.childIds[0], { opacity: 0.5 })
  await Promise.resolve()
  expect(drawn()).toEqual([['Star shape', 0.5]])
  editor.setComponentPropertyDefault(main, swap, sun)
  await Promise.resolve()
  expect(drawn()).toEqual([['Sun shape', 1]])
})

test('a swap is redone after the steps before it were undone too', async () => {
  const { editor, swap, moon, set, text, drawn } = await button()
  set(text, 'Buy')
  set(swap, moon)
  editor.undoAction()
  editor.undoAction()
  expect(drawn()).toEqual([['Star shape', 1]])
  editor.redoAction()
  editor.redoAction()
  expect(drawn()).toEqual([['Moon shape', 1]])
})
