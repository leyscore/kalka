import { expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { idOf, instanceOf, layer, openLayers, override } from '#fig-tests/helpers/records'
import { applyDocumentLayoutBindings } from '#fig/document/bindings/layout'

import { SceneGraph } from '@kalka/scene-graph'

test('a size saved for an instance is not replaced by its variable, other fields are', () => {
  const graph = new SceneGraph()
  const { id: collectionId } = graph.createCollection('Sizes')
  const { id: size } = graph.createVariable('Size', 'FLOAT', collectionId, 16)
  const saved = { width: 14.253506660461426, height: 14.253506660461426 }
  const node = graph.createNode('FRAME', graph.getPages()[0].id, {
    ...saved,
    itemSpacing: 15,
    boundVariables: { width: size, height: size, itemSpacing: size }
  })
  applyDocumentLayoutBindings(graph, new Set([node.id]), [node])
  expect(node).toMatchObject({ ...saved, itemSpacing: 16 })
})

test('each instance has the value of a variable in the mode that it picks', () => {
  const [light, dark] = [guid(1, 10), guid(2, 10)]
  const theme = { assetRef: { key: 'theme', version: 'v1' } }
  const modes = layer('VARIABLE_SET', {
    ...theme.assetRef,
    variableSetModes: [
      { id: light, name: 'Light' },
      { id: dark, name: 'Dark' }
    ]
  })
  const width = layer('VARIABLE', {
    key: 'width',
    version: 'v1',
    variableSetID: theme,
    variableResolvedType: 'FLOAT',
    variableDataValues: {
      entries: [light, dark].map((modeID, index) => ({
        modeID,
        variableData: { dataType: 'FLOAT', value: { floatValue: 100 + index * 10 } }
      }))
    }
  })
  const bar = layer('RECTANGLE', { name: 'Bar', size: { x: 50, y: 20 } })
  const component = layer('SYMBOL', {}, [bar])
  const alias = { assetRef: { key: 'width', version: 'v1' } }
  const entries = [{ variableField: 'WIDTH', variableData: { value: { alias } } }]
  const placed = [light, dark].map((variableModeID) =>
    instanceOf(
      component,
      { variableModeBySetMap: { entries: [{ variableSetID: theme, variableModeID }] } },
      [override([bar], { variableConsumptionMap: { entries } })]
    )
  )
  const { graph, at } = openLayers([modes, width, component, ...placed])

  for (const [index, instance] of placed.entries()) {
    const inside = at(instance, 'Bar')
    const mode = graph.getNodeVariableModeId(inside.id, idOf(modes))
    expect(inside.boundVariables.width).toBe(idOf(width))
    expect(graph.resolveVariable(idOf(width), mode)).toBe(100 + index * 10)
    expect(inside.width).toBe(100 + index * 10)
  }
})
