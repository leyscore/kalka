import { describe, expect, test } from 'bun:test'

import { nodeProxyToJSON } from '@kalka/core/figma-api/serialization'

import { Script } from '../helpers/script'

const RED = { r: 1, g: 0, b: 0, a: 1 }

function collection(name: string) {
  const figma = new Script()
  return { figma, made: figma.createVariableCollection(name) }
}

describe('the variables of a document', () => {
  test('are listed, all or by type, and found by id', () => {
    const { figma, made } = collection('Colors')
    expect(figma.getLocalVariables()).toEqual([])
    const primary = figma.createVariable('primary', 'COLOR', made.id, RED)
    const listed = (type?: 'COLOR' | 'FLOAT') =>
      figma.getLocalVariables(type).map((variable) => variable.name)
    expect([listed(), listed('COLOR'), listed('FLOAT')]).toEqual([['primary'], ['primary'], []])
    expect(figma.getVariableById(primary.id)?.name).toBe('primary')
    expect(figma.getVariableById('nonexistent')).toBeNull()
  })

  test('are in collections, listed and found by id', () => {
    const { figma, made } = collection('Colors')
    expect(figma.getLocalVariableCollections().map(({ name }) => name)).toEqual(['Colors'])
    expect(figma.getVariableCollectionById(made.id)?.name).toBe('Colors')
    expect(figma.getVariableCollectionById('nonexistent')).toBeNull()
  })

  test('copy the value that a script sets', () => {
    const { figma, made } = collection('Colors')
    const variable = figma.createVariable('Color', 'COLOR', made.id)
    const passed = { ...RED }
    figma.setVariableValue(variable.id, made.defaultModeId, passed)
    passed.r = 0
    expect(variable.valuesByMode[made.defaultModeId]).toEqual(RED)
  })
})

describe('the modes of a layer', () => {
  test('come from its parent before the document, in a frozen copy', () => {
    const figma = new Script()
    const modes = ['light', 'dark'].map((modeId) => ({ modeId, name: modeId }))
    figma.graph.addCollection({
      id: 'theme',
      name: 'Theme',
      modes,
      defaultModeId: 'light',
      variableIds: []
    })
    figma.graph.setActiveMode('theme', 'dark')
    const parent = figma.draw('FRAME')
    const child = figma.draw('RECTANGLE', { inside: parent })
    const light = { theme: 'light' }
    figma.graph.updateNode(parent.id, { variableModes: light })
    expect([parent, child].map((layer) => layer.explicitVariableModes)).toEqual([light, {}])
    expect(child.resolvedVariableModes).toEqual(light)
    expect(Object.isFrozen(child.resolvedVariableModes)).toBe(true)
  })
})

describe('the bindings of a layer', () => {
  test('are listed by nodeProxyToJSON with the name of the variable', () => {
    const { figma, made } = collection('Colors')
    const { id } = figma.createVariable('primary', 'COLOR', made.id, RED)
    const rect = figma.draw('RECTANGLE')
    const json = () => nodeProxyToJSON(figma.graph, figma, rect.id)
    expect(json().boundVariables).toBeUndefined()
    figma.bindVariable(rect.id, 'fills/0/color', id)
    expect(json().boundVariables).toMatchObject({
      'fills/0/color': { variableId: id, variableName: 'primary' }
    })
  })

  test('scale with an imported instance, and lay it out again', () => {
    const { figma, made } = collection('Spacing')
    const { graph } = figma
    const space = figma.createVariable('First', 'FLOAT', made.id, 10)
    const set = (value: number) => figma.setVariableValue(space.id, made.defaultModeId, value)
    const instance = graph.createNode('INSTANCE', figma.currentPageId, {
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG',
      paddingLeft: 2.5,
      boundVariables: { paddingLeft: space.id },
      variableBindingScales: { paddingLeft: 0.25 }
    })
    graph.setNodeFieldsRaw(instance.id, { source: { ...instance.source, format: 'fig' } })
    const child = graph.createNode('RECTANGLE', instance.id, { width: 5, height: 5 })

    set(20)
    expect([instance.paddingLeft, instance.width, child.x]).toEqual([5, 10, 5])
    figma.unbindVariable(instance.id, 'paddingLeft')
    set(80)
    expect(instance.paddingLeft).toBe(5)
  })
})
