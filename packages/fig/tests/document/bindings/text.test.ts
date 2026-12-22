import { describe, expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { idOf, instanceOf, layer, openLayers, override } from '#fig-tests/helpers/records'

import type { NodeChange, VariableDataEntry } from '@kalka/kiwi/fig/codec'

const MODE = guid(1, 10)

/** A variable with this one value, in a collection of its own. */
function variable(value: string | number) {
  const type = typeof value === 'string' ? 'STRING' : 'FLOAT'
  const data = typeof value === 'string' ? { textValue: value } : { floatValue: value }
  const collection = layer('VARIABLE_SET', { variableSetModes: [{ id: MODE, name: 'Default' }] })
  const made = layer('VARIABLE', {
    variableSetID: { guid: collection.record.guid },
    variableResolvedType: type,
    variableDataValues: {
      entries: [{ modeID: MODE, variableData: { dataType: type, value: data } }]
    }
  })
  const alias: VariableDataEntry = {
    dataType: 'ALIAS',
    resolvedDataType: type,
    value: { alias: { guid: made.record.guid } }
  }
  return { id: idOf(made), alias, layers: [collection, made] }
}

const textFrom = (variableData: VariableDataEntry): NodeChange => ({
  variableConsumptionMap: { entries: [{ variableField: 'TEXT_DATA', variableData }] }
})
const label = (characters: string, fields: NodeChange = {}) =>
  layer('TEXT', { name: 'Label', textData: { characters }, ...fields })

describe('text set by a variable', () => {
  test('is that of the variable, not what was saved with the layer', () => {
    const { alias, layers } = variable('Bound')
    const text = label('Outdated', textFrom(alias))
    expect(openLayers([...layers, text]).at(text).text).toBe('Bound')
  })

  // Figma lets go of the text an instance wrote over a layer once the layer is bound.
  test('is that of the variable in an instance that has another text there', () => {
    const { id, alias, layers } = variable('Bound')
    const text = label('Bound', textFrom(alias))
    const component = layer('SYMBOL', {}, [text])
    const written = override([text], { textData: { characters: 'Written over' } })
    const placed = instanceOf(component, {}, [written])
    const { at } = openLayers([...layers, component, placed])
    expect(at(placed, 'Label')).toMatchObject({ text: 'Bound', boundVariables: { text: id } })
  })

  test('can be so in one instance alone, which then has no text of its own', () => {
    const { alias, layers } = variable('9+')
    const text = label('Default')
    const component = layer('SYMBOL', {}, [text])
    const placed = instanceOf(component, {}, [override([text], textFrom(alias))])
    const { at } = openLayers([...layers, component, placed])
    expect(at(placed, 'Label').text).toBe('9+')
    expect(at(text).text).toBe('Default')
  })

  // As in the labels of the "ChatGPT 5 Web" kit.
  test('can be a number, which Figma turns into text', () => {
    const { id, alias, layers } = variable(12.5)
    const text = label(
      '16',
      textFrom({
        dataType: 'EXPRESSION',
        resolvedDataType: 'STRING',
        value: {
          expressionValue: { expressionFunction: 'STRINGIFY', expressionArguments: [alias] }
        }
      })
    )
    const { at } = openLayers([...layers, text])
    expect(at(text)).toMatchObject({ text: '12.50', boundVariables: { text: id } })
  })
})
