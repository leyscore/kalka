import { expect, test } from 'bun:test'

import { Frame, isTreeNode, node, Rectangle, Text } from '#design-jsx/index'

test('an element is its name, its attributes and what is in it', () => {
  const words = Text({ size: 14, children: 'Buy now' })
  const button = Frame({ name: 'Button', w: 120, bg: '#111', children: [Rectangle({}), words] })

  expect(isTreeNode(button)).toBeTrue()
  expect(words).toMatchObject({ type: 'text', props: { size: 14 }, children: ['Buy now'] })
  expect(button).toMatchObject({
    type: 'frame',
    props: { name: 'Button', w: 120, bg: '#111' },
    children: [{ type: 'rectangle', children: [] }, words]
  })
})

test('lists in an element are the elements they hold, without those that are missing', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((name) => Rectangle({ name }))
  expect(node('frame', { children: [null, [a, [b]], undefined, c] }).children).toEqual([a, b, c])
})
