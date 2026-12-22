import { describe, expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import {
  createBindingNormalizer,
  resolveDocumentBindingReferences
} from '#fig/document/bindings/references'

import { nodeChangeToProps } from '@kalka/fig/node-change'
import type { NodeChange, VariableConsumptionEntry, VariableDataEntry } from '@kalka/kiwi/fig/codec'

// Fields are bound in two maps: the older one of variables, and one of any parameter, which goes
// first. Library variables are named there by key and version, which the document has ids for.

const named = (key: string) => ({ assetRef: { key, version: 'v1' } })
const variableNamed = (key: string): VariableDataEntry => ({
  dataType: 'ALIAS',
  value: { alias: named(key) }
})
const binding = (
  variableField: VariableConsumptionEntry['variableField'],
  variableData?: VariableDataEntry
): VariableConsumptionEntry => (variableData ? { variableField, variableData } : { variableField })

const resource = (id: number, type: string, key: string): NodeChange => ({
  guid: guid(id),
  type,
  key,
  version: 'v1'
})
const WIDTH = resource(1, 'VARIABLE', 'width')

/** Resolves the last of the records, which is given back, with the references left unresolved. */
function resolveLast(records: NodeChange[]) {
  const unresolved: unknown[] = []
  const resolved = resolveDocumentBindingReferences(records, (reference) =>
    unresolved.push(reference)
  )
  return { record: resolved[resolved.length - 1], unresolved }
}

describe.each(['variableConsumptionMap', 'parameterConsumptionMap'] as const)(
  'library variables in the %s',
  (map) => {
    const halved: VariableDataEntry = {
      dataType: 'EXPRESSION',
      value: {
        expressionValue: {
          expressionFunction: 'MULTIPLY',
          expressionArguments: [{ value: { floatValue: 0.5 } }, variableNamed('width')]
        }
      }
    }

    test.each([
      ['alone', variableNamed('width'), 1],
      ['in a product', halved, 0.5]
    ])('are found by key, %s', (_how, data, scale) => {
      const modes = [{ variableSetID: named('theme'), variableModeID: guid(10) }]
      const records: NodeChange[] = [
        WIDTH,
        resource(2, 'VARIABLE', 'accent'),
        resource(3, 'VARIABLE_SET', 'theme'),
        {
          guid: guid(4),
          type: 'RECTANGLE',
          [map]: { entries: [binding('WIDTH', data)] },
          fillPaints: [{ type: 'SOLID', colorVar: variableNamed('accent') }],
          variableModeBySetMap: { entries: modes }
        }
      ]
      const asRead = structuredClone(records)

      const { record, unresolved } = resolveLast(records)
      expect(unresolved).toEqual([])
      expect(records).toEqual(asRead)
      expect(nodeChangeToProps(record, [])).toMatchObject({
        boundVariables: { width: '1:1', 'fills/0/color': '1:2' },
        variableBindingScales: { width: scale },
        variableModes: { '1:3': '1:10' }
      })
    })
  }
)

describe('a field that the newer map speaks of too', () => {
  const inBoth = (entries: VariableConsumptionEntry[]): NodeChange => ({
    guid: guid(9),
    type: 'RECTANGLE',
    variableConsumptionMap: { entries },
    parameterConsumptionMap: { entries: [binding('WIDTH')] }
  })

  test('is no longer bound when that says nothing, unlike other fields', () => {
    const to = (id: number): VariableDataEntry => ({ value: { alias: { guid: guid(id) } } })
    const record = inBoth([binding('WIDTH', to(1)), binding('HEIGHT', to(2))])
    expect(nodeChangeToProps(record, []).boundVariables).toEqual({ height: '1:2' })
  })

  test('is not looked up, so its variable can be gone', () => {
    const record = inBoth([binding('WIDTH', variableNamed('retired'))])
    expect(resolveLast([record]).unresolved).toEqual([])
  })

  // Large files are decoded a record at a time, and resolved so.
  test('is left alone as well when its record is resolved by itself', () => {
    const record = inBoth([
      binding('WIDTH', variableNamed('width')),
      binding('HEIGHT', variableNamed('width'))
    ])
    const { record: withOthers } = resolveLast([WIDTH, structuredClone(record)])

    createBindingNormalizer([WIDTH, structuredClone(record)])(record)
    expect(record).toEqual(withOthers)
    const aliases = record.variableConsumptionMap?.entries?.map(
      ({ variableData }) => variableData?.value?.alias
    )
    expect(aliases).toEqual([named('width'), expect.objectContaining({ guid: guid(1) })])
  })
})
