import { expect, test } from 'bun:test'

import { idsAlong } from '#core-tests/helpers/fig/records'
import { add, box } from '#core-tests/helpers/sketch'

import { FigmaAPI } from '@kalka/core'
import { symbolOverridesOf, type SymbolOverride } from '@kalka/fig/instance-overrides'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { named, reopen, savedRecords } from '../roundtrip/reopen'

// An instance names a layer it changes by the way to it: each nested instance to go into, then the
// layer. Figma, whose clipboard this was read from, knows these by their record in the component
// they belong to. The copies in the instance have no record, so no path can name them.

/** A card with an instance in it, itself placed on the page. */
function drawCard() {
  const graph = new SceneGraph()
  const badge = add(graph, 'COMPONENT', 'Badge', box(0, 0, 40, 20))
  add(graph, 'TEXT', 'Count', { ...box(0, 0, 20, 16), text: '1' }, badge)
  const card = add(graph, 'COMPONENT', 'Card', box(0, 100, 200, 80))
  graph.createInstance(badge.id, card.id, { name: 'Card badge' })
  const placed = graph.createInstance(card.id, graph.getPages()[0].id, { name: 'Placed' })
  if (!placed) throw new Error('No instance')
  return { graph, badgeInside: graph.getChildren(placed.id)[0] }
}

function changeSaved(records: NodeChange[], field: keyof SymbolOverride) {
  const idOf = (name: string) => {
    const found = records.find((candidate) => candidate.name === name)
    if (!found?.guid) throw new Error(`"${name}" was not saved`)
    return guidToString(found.guid)
  }
  const placed = records.find(({ name }) => name === 'Placed')
  const change = (placed ? symbolOverridesOf(placed) : []).find((one) => one[field])
  return { change, idOf }
}

const firstInside = (graph: SceneGraph, { id }: SceneNode) => graph.getChildren(id)[0]

test('text changed in an instance within an instance is found by its component', async () => {
  const { graph, badgeInside } = drawCard()
  const count = firstInside(graph, badgeInside)
  new FigmaAPI(graph).wrapNode(count.id).characters = '42'

  const { change, idOf } = changeSaved(await savedRecords(graph), 'textData')
  expect(idsAlong(change?.guidPath)).toEqual([idOf('Card badge'), idOf('Count')])

  const reopened = await reopen(graph)
  const badge = firstInside(reopened, named(reopened, 'Placed'))
  expect(firstInside(reopened, badge).text).toBe('42')
})

test('an instance swapped within an instance is found by its record in the component', async () => {
  const { graph, badgeInside } = drawCard()
  const star = add(graph, 'COMPONENT', 'Star', box(0, 300, 16, 16))
  graph.swapInstanceComponent(badgeInside.id, star.id)

  const { change, idOf } = changeSaved(await savedRecords(graph), 'overriddenSymbolID')
  expect(idsAlong(change?.guidPath)).toEqual([idOf('Card badge')])
  expect(idsAlong({ guids: [change?.overriddenSymbolID ?? { sessionID: 0, localID: 0 }] })).toEqual(
    [idOf('Star')]
  )

  const reopened = await reopen(graph)
  const { componentId } = firstInside(reopened, named(reopened, 'Placed'))
  expect(reopened.getNode(componentId ?? '')?.name).toBe('Star')
})
