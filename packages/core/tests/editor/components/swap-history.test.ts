import { expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { at, box, component, doAndUndo, stage, words } from '#core-tests/helpers/stage'

const HUG = {
  layoutMode: 'HORIZONTAL',
  primaryAxisSizing: 'HUG',
  counterAxisSizing: 'HUG'
} as const

/** A button as wide as its icon, which is a property like its label, and an instance of it. */
async function button() {
  const icon = (name: string, size: number) =>
    component(name, at(0, 0, size, size), box(`${name} shape`, at(0, 0, size, size)))
  const drawn = stage([
    icon('Star', 20),
    icon('Moon', 50),
    icon('Sun', 30),
    component('Button', HUG, words('Label', { text: 'Send', visible: false }))
  ])
  const { editor, id, layer, place } = drawn
  place('Star', 'Icon', 'Button')
  editor.runLayoutForNode(id('Button'))
  place('Button', 'Placed')
  await Promise.resolve()
  const text = expectDefined(editor.exposeComponentProperty(id('Label'), 'TEXT', 'Label'), 'text')
  const swap = editor.exposeComponentProperty(id('Icon'), 'INSTANCE_SWAP', 'Icon') ?? ''
  const [, iconId] = layer('Placed').childIds
  return {
    ...drawn,
    text,
    swap,
    set: (property: string, value: string) =>
      editor.setInstanceComponentProperty(id('Placed'), property, value),
    /** What the icon of the instance is drawn with, and how wide that makes the instance. */
    look: () => [
      ...editor.graph.getChildren(iconId).map(({ name, opacity }) => [name, opacity]),
      layer('Placed').width
    ]
  }
}

test('an icon still follows its component once a swap of it is undone', async () => {
  const { editor, id, layer, swap, set, look } = await button()
  expect(look()).toEqual([['Star shape', 1], 20])
  expect(doAndUndo(editor, look, () => set(swap, id('Moon')))).toEqual([['Moon shape', 1], 50])
  editor.undoAction()

  editor.graph.updateNode(layer('Icon').childIds[0], { opacity: 0.5 })
  await Promise.resolve()
  expect(look()).toEqual([['Star shape', 0.5], 20])
  editor.setComponentPropertyDefault(id('Button'), swap, id('Sun'))
  await Promise.resolve()
  expect(look()[0]).toEqual(['Sun shape', 1])
})

test('a swap is redone after the steps before it were undone too', async () => {
  const { editor, id, text, swap, set, look } = await button()
  const before = look()
  set(text, 'Buy')
  set(swap, id('Moon'))
  editor.undoAction()
  editor.undoAction()
  expect(look()).toEqual(before)
  editor.redoAction()
  editor.redoAction()
  expect(look()).toEqual([['Moon shape', 1], 50])
})
