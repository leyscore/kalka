import { expect, test } from 'bun:test'

import {
  INNER,
  NESTED,
  OUTER,
  OUTER_INSTANCE,
  PAGE,
  components,
  guid,
  id,
  instance,
  read,
  record,
  swapAt
} from '#fig-tests/helpers/component-loops'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

const swapping = (component: number, to: number) =>
  ({
    symbolData: { symbolID: guid(component), symbolOverrides: [swapAt([NESTED], to)] }
  }) as Partial<NodeChange>

test('an instance that swaps its own component into itself shows one copy and ends', () => {
  const reader = read(components({ nested: swapping(OUTER, OUTER) }))
  expect(reader.instance(NESTED)).toEqual({
    id: id(NESTED),
    main: id(OUTER),
    children: [{ id: id(NESTED), main: id(OUTER), children: [] }]
  })
  expect(reader.leftOut()).toEqual([id(NESTED)])
})

test('so does one that swaps in the component it is drawn in, from the component around that', () => {
  const reader = read([
    record(PAGE, 'CANVAS', undefined, '!'),
    record(OUTER, 'SYMBOL', PAGE, '!'),
    record(INNER, 'SYMBOL', OUTER, '!'),
    instance(NESTED, INNER, '!', OUTER, swapping(OUTER, INNER)),
    instance(OUTER_INSTANCE, PAGE, '#', INNER)
  ])
  const copy = { id: id(NESTED), main: id(INNER), children: [] }
  const shown = { id: id(NESTED), main: id(OUTER), children: [{ id: id(INNER), children: [copy] }] }
  expect(reader.instance(OUTER_INSTANCE)).toEqual({
    id: id(OUTER_INSTANCE),
    main: id(INNER),
    children: [shown]
  })
  expect(reader.leftOut()).toEqual([id(NESTED)])
})
