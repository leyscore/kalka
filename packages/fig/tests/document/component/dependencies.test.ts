import { expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { componentDependencies } from '#fig/document/component/dependencies'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

test('a layer needs every component it could show, wherever its record names it', () => {
  const swap = { defID: guid(90), varValue: { value: { symbolIdValue: { guid: guid(3) } } } }
  const record = {
    symbolData: {
      symbolID: guid(1),
      symbolOverrides: [{ overriddenSymbolID: guid(2), componentPropAssignments: [swap] }]
    },
    componentPropAssignments: [{ defID: guid(91), value: { guidValue: guid(1) } }],
    componentPropDefs: [
      { type: 'INSTANCE_SWAP', initialValue: { guidValue: guid(4) } },
      // Text that reads like an id is text.
      { type: 'TEXT', initialValue: { textValue: '1:999' } }
    ]
  } as NodeChange
  const asRead = structuredClone(record)
  expect(componentDependencies(record)).toEqual(new Set(['1:1', '1:2', '1:3', '1:4']))
  expect(record).toEqual(asRead)
})
