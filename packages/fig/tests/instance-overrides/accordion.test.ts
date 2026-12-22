import { describe, expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { charactersOf } from '#fig-tests/helpers/occurrences'
import { idOf, instanceOf, layer } from '#fig-tests/helpers/records'
import { interpretInstance } from '#fig/instance-overrides/interpret'
import type { InstanceOccurrence } from '#fig/instance-overrides/occurrence/types'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

import reduced from './fixtures/accordion-instance-paths.json'
import complete from './fixtures/accordion-source-closure.json'

// The accordion of the shadcn/ui kit, instance 7:283, has three items. The first shows component
// 7:251, and the others 7:156, whose label is layer 4:483. The texts are those that Figma shows.
const ACCORDION = '7:283'
const LABEL = '4:483'
const ITEMS = ['7:251', '7:156', '7:156']

function* within(shown: InstanceOccurrence): Generator<InstanceOccurrence> {
  yield shown
  for (const child of shown.children) yield* within(child)
}
const sourced = (shown: InstanceOccurrence, id: string) =>
  [...within(shown)].filter(({ sourceId }) => sourceId === id)
const mainsOf = ({ children }: InstanceOccurrence) =>
  children.map(({ mainComponentId }) => mainComponentId)

describe('an accordion with three items', () => {
  const records = () => structuredClone(reduced) as NodeChange[]

  test('has the label of each item, at the size that the accordion gives to them', () => {
    const read = records()
    const shown = interpretInstance(read, ACCORDION)
    expect(shown.mainComponentId).toBe('7:186')
    expect(shown.children.map(({ sourceId }) => sourceId)).toEqual(['7:163', '7:169', '7:175'])
    expect(mainsOf(shown)).toEqual(ITEMS)

    const labels = shown.children.slice(1).flatMap((item) => sourced(item, LABEL).slice(0, 1))
    expect(labels.map(charactersOf)).toEqual(['Is it styled?', 'Is it animated?'])
    expect(labels.map(({ properties }) => properties.fontSize)).toEqual([16, 16])
    expect(labels[0]).not.toBe(labels[1])

    // Figma shows the first item 92 high, once its content has made it grow. This is before that.
    const [open] = shown.children
    expect(open.properties).toMatchObject({ name: 'AccordionItem', size: { x: 440, y: 56 } })
    expect(sourced(open, '7:254')).not.toBeEmpty()
    expect(read).toEqual(records())
  })

  test('is the same in whatever order the file has its records', () => {
    expect(interpretInstance(records().toReversed(), ACCORDION)).toEqual(
      interpretInstance(records(), ACCORDION)
    )
  })

  test('is told of two colours for a layer that is gone, with all the records of the kit', () => {
    const told: unknown[] = []
    const shown = interpretInstance(complete as NodeChange[], ACCORDION, {
      onUnresolvedProperty: (diagnostic) => void told.push(diagnostic)
    })
    expect(mainsOf(shown)).toEqual(ITEMS)
    const firstTexts = shown.children.map((item) => {
      const text = [...within(item)].find(({ properties }) => properties.type === 'TEXT')
      return text && charactersOf(text)
    })
    expect(firstTexts).toEqual(['Is it accessible?', 'Is it styled?', 'Is it animated?'])
    // They are of the arrow, 7:95, which the item that was swapped does not have.
    const gone = {
      ownerId: '7:95',
      mainComponentId: '7:94',
      path: [guid(93, 7)],
      reason: 'missing-target'
    }
    expect(told).toEqual([gone, gone])
  })
})

test('an instance of itself shows nothing, and that is told', () => {
  const loop = instanceOf(layer('SYMBOL'))
  loop.record.symbolData = { symbolID: loop.record.guid }
  const told: string[] = []
  const { children } = interpretInstance([loop.record], idOf(loop), {
    onCyclicComponent: ({ instanceId }) => void told.push(instanceId)
  })
  expect(children).toEqual([])
  expect(told).toEqual([idOf(loop)])
})
