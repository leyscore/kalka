import { expect, test } from 'bun:test'

import { groupComponentBindings } from '#vue/controls/component-props/bindings'

import { componentLibrary } from './library'

test('a layer drawn in every variant is listed once, apart from its namesake beside it', () => {
  const { graph, componentSet, component, text } = componentLibrary()
  const button = componentSet('Button')
  const variants = Array.from({ length: 23 }, (_, at) => component(`Size=${at}`, {}, button.id))
  const labels = variants.flatMap(({ id }) => [text('Label', {}, id), text('Label', {}, id)])
  const bindings = labels.map((node) => ({
    node,
    nodeId: node.id,
    name: node.name,
    field: 'TEXT' as const
  }))

  const [first, second, ...others] = groupComponentBindings(graph, bindings)
  expect(others).toEqual([])
  for (const group of [first, second])
    expect(group.bindings.map(({ variantId }) => variantId)).toEqual(variants.map(({ id }) => id))
})
