import { expect, test } from 'bun:test'

import { iconNames, withIcon } from '@kalka/scene-graph'

import { box, frame, stage } from '../helpers/stage'

test('the icons of a document are listed once each, in the order they are met', () => {
  const s = stage(
    frame('Heart'),
    frame('Card', {}, frame('Home'), frame('Heart again')),
    // Only named like the frame of an icon.
    box('Icon / lucide:star')
  )
  const icons = { Heart: 'lucide:heart', Home: 'mdi:home', 'Heart again': 'lucide:heart' }
  for (const [layer, name] of Object.entries(icons))
    s.graph.updateNode(s.id(layer), { pluginData: withIcon(s.layer(layer), { name }) })
  expect(iconNames(s.graph.getAllNodes())).toEqual(['lucide:heart', 'mdi:home'])
})
