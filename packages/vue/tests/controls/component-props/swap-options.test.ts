import { expect, test } from 'bun:test'

import type { ComponentPropertyDefinition } from '@kalka/scene-graph'

import { instanceSwapOptions } from '#vue/controls/component-props/model'

import { componentLibrary } from './library'

const iconSwap = (defaultValue = ''): ComponentPropertyDefinition => ({
  id: '1:4',
  name: 'Icon',
  type: 'INSTANCE_SWAP',
  defaultValue
})

test('an icon cannot be swapped for a component that contains it, however deep', () => {
  const { graph, component, componentSet, use } = componentLibrary()
  const star = component('Star')
  const button = component('Button')
  use(star, button.id)
  const card = component('Card')
  const buttonInCard = use(button, card.id)
  const info = component('State=Info', {}, componentSet('Badge').id)

  const layers = [...graph.getAllNodes()]
  const swap = iconSwap(star.id)
  const options = instanceSwapOptions(graph, layers, swap, star.id, [buttonInCard.id])
  // Variants go by the name of their set too.
  expect(options.map(({ value, label }) => [value, label])).toEqual([
    [info.id, 'Badge / State=Info'],
    [star.id, 'Star']
  ])
})

test('an icon that no layer shows yet cannot be its own component either', () => {
  const { graph, component, use } = componentLibrary()
  const [star, button, card] = [component('Star'), component('Button'), component('Card')]
  use(button, card.id)
  const options = instanceSwapOptions(graph, [star, button, card], iconSwap(), '', [button.id])
  expect(options.map(({ label }) => label)).toEqual(['Star'])
})
