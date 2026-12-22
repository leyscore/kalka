import { describe, expect, test } from 'bun:test'

import { parseFixture } from '#core-tests/helpers/fig/fixtures'
import { add, color, line, solid } from '#core-tests/helpers/sketch'
import { runsHeavyTests } from '#core-tests/helpers/test-utils'
import { pick } from 'es-toolkit/object'

import { createEditor, FigmaAPI } from '@kalka/core'
import { SceneGraph, type Variable, type VariableCollection } from '@kalka/scene-graph'

import { named, reopen } from './reopen'

type Modes = VariableCollection['modes']

/** A collection of the file, which has the ids that it was saved with. */
function collection(
  graph: SceneGraph,
  id: string,
  modes: Modes,
  more: Partial<VariableCollection> = {}
): void {
  const defaultModeId = modes[0].modeId
  graph.addCollection({ id, name: 'Theme', modes, defaultModeId, variableIds: [], ...more })
}

function variable(
  graph: SceneGraph,
  collectionId: string,
  id: string,
  fields: Pick<Variable, 'name' | 'type' | 'valuesByMode'> & Partial<Variable>
): void {
  graph.addVariable({ id, collectionId, description: '', hiddenFromPublishing: false, ...fields })
}

function theVariable(graph: SceneGraph, name: string): Variable {
  const [found, ...others] = [...graph.variables.values()].filter((each) => each.name === name)
  if (!found || others.length > 0) throw new Error(`There is not one variable named ${name}`)
  return found
}

describe('a variable', () => {
  test('is saved with its value, whatever its type', async () => {
    const graph = new SceneGraph()
    const tokens = graph.createCollection('Tokens')
    const values = {
      'color/primary': color(0.25, 0.5, 0.75),
      'spacing/base': 8,
      visible: true,
      label: 'Hello'
    }
    graph.createVariable('color/primary', 'COLOR', tokens.id, values['color/primary'])
    graph.createVariable('spacing/base', 'FLOAT', tokens.id, 8)
    graph.createVariable('visible', 'BOOLEAN', tokens.id, true)
    graph.createVariable('label', 'STRING', tokens.id, 'Hello')

    const opened = await reopen(graph)
    const [saved, ...others] = opened.variableCollections.values()
    expect(others).toEqual([])
    expect(saved.name).toBe('Tokens')
    const read = saved.variableIds.map((id) => opened.variables.get(id))
    expect(read.map((each) => each?.type)).toEqual(['COLOR', 'FLOAT', 'BOOLEAN', 'STRING'])
    expect(
      Object.fromEntries(read.map((each) => [each?.name, each && Object.values(each.valuesByMode)]))
    ).toEqual(Object.fromEntries(Object.entries(values).map(([name, value]) => [name, [value]])))
  })

  test('is saved with all that is said about it, and what plugins keep in it', async () => {
    const graph = new SceneGraph()
    const notes = (value: string) => [
      { pluginId: 'kalka', key: 'note', value },
      { pluginId: 'tokens-studio', key: 'path', value: `radius.${value}` }
    ]
    const about: Partial<Variable> = {
      description: 'Cards and sheets',
      hiddenFromPublishing: true,
      scopes: ['CORNER_RADIUS'],
      codeSyntax: { WEB: '--radius-card', iOS: 'Radius.card' },
      pluginData: notes('variable')
    }
    collection(graph, '4:60', [{ modeId: '4:3', name: 'Base' }], { pluginData: notes('all') })
    const card = { name: 'Radius/card', type: 'FLOAT' as const, valuesByMode: { '4:3': 12 } }
    variable(graph, '4:60', '5:2', { ...card, ...about })

    const opened = await reopen(graph)
    expect(opened.variables.get('5:2')).toMatchObject(about)
    expect(opened.variableCollections.get('4:60')?.pluginData).toEqual(notes('all'))
  })

  test('is still the one that a text shows', async () => {
    const graph = new SceneGraph()
    const count = graph.createVariable(
      'Badge Count',
      'STRING',
      graph.createCollection('Content').id,
      '9+'
    )
    graph.bindVariable(add(graph, 'TEXT', 'Label', { text: '9+' }).id, 'text', count.id)

    const opened = await reopen(graph)
    const label = named(opened, 'Label', 'TEXT')
    expect(label.text).toBe('9+')
    expect(label.boundVariables.text).toBe(theVariable(opened, 'Badge Count').id)
  })

  test('is still bound to the radius, the fill and the stroke of a layer', async () => {
    const graph = new SceneGraph()
    const { id } = graph.createCollection('Tokens')
    const card = add(graph, 'RECTANGLE', 'Card', {
      cornerRadius: 12,
      fills: [solid(1, 1, 1)],
      strokes: [line(1, solid(0.125, 0.25, 0.5))]
    })
    const bound = {
      cornerRadius: graph.createVariable('radius', 'FLOAT', id, 12),
      'fills/0/color': graph.createVariable('surface', 'COLOR', id, color(1, 1, 1)),
      'strokes/0/color': graph.createVariable('border', 'COLOR', id, color(0.125, 0.25, 0.5))
    }
    for (const [field, { id: variableId }] of Object.entries(bound))
      graph.bindVariable(card.id, field, variableId)

    const opened = await reopen(graph)
    const names = Object.entries(named(opened, 'Card').boundVariables).map(
      ([field, variableId]) => [field, opened.variables.get(variableId)?.name]
    )
    expect(Object.fromEntries(names)).toMatchObject({
      cornerRadius: 'radius',
      'fills/0/color': 'surface',
      'strokes/0/color': 'border'
    })
  })

  test('in place of another in an instance leaves the one of its component', async () => {
    const graph = new SceneGraph()
    const { id } = graph.createCollection('Schemes')
    const plain = graph.createVariable('On Surface', 'COLOR', id, color(0.125, 0.125, 0.125))
    const variant = graph.createVariable('Variant', 'COLOR', id, color(0.25, 0.25, 0.25))
    const icon = add(graph, 'COMPONENT', 'Icon')
    const shape = add(graph, 'RECTANGLE', 'Shape', { fills: [solid(0.125, 0.125, 0.125)] }, icon)
    graph.bindVariable(shape.id, 'fills/0/color', plain.id)
    const use = graph.createInstance(icon.id, graph.getPages()[0].id)
    const [usedShape] = graph.getChildren(use?.id ?? '')
    graph.bindVariable(usedShape.id, 'fills/0/color', variant.id)

    const opened = await reopen(graph)
    const shapeIn = (type: 'COMPONENT' | 'INSTANCE') =>
      opened.getChildren(named(opened, 'Icon', type).id)[0]
    const nameOf = (type: 'COMPONENT' | 'INSTANCE') =>
      opened.variables.get(shapeIn(type).boundVariables['fills/0/color'])?.name
    expect(nameOf('COMPONENT')).toBe('On Surface')
    expect(nameOf('INSTANCE')).toBe('Variant')
    expect(shapeIn('INSTANCE').fills[0].color).toEqual(color(0.25, 0.25, 0.25))
  })
})

describe('the CSS of a token', () => {
  /** Saves a number of which a mode has an expression that came to `resolved`. */
  async function gutter(value: number, css: string, resolved: number) {
    const graph = new SceneGraph()
    const { id, defaultModeId: mode } = graph.createCollection('Space')
    graph.createVariable('Gutter', 'FLOAT', id, value).expressions = { [mode]: { css, resolved } }
    const read = theVariable(await reopen(graph), 'Gutter')
    return { value: read.valuesByMode[mode], css: read.expressions?.[mode]?.css }
  }

  test('is saved, also on a number that a file has no room for', async () => {
    const { css } = await gutter(1234.567, 'calc(100vw / 3)', 1234.567)
    expect(css).toBe('calc(100vw / 3)')
  })

  test('is forgotten when the number was changed since, by another app', async () => {
    const read = await gutter(20, 'clamp(1rem, 4vw, 2rem)', 16)
    expect(read).toEqual({ value: 20, css: undefined })
  })

  test('is saved with its unit and the conditions of its modes, as no data of a plugin', async () => {
    const graph = new SceneGraph()
    const dark = { modeId: '4:8', name: 'Dark', condition: '[data-theme="dark"]' }
    const modes = [{ modeId: '4:7', name: 'Light' }, dark]
    collection(graph, '4:70', modes, { modeAttribute: 'data-scheme' })
    const css: Partial<Variable> = {
      codeSyntax: { WEB: 'var(--page-gutter)' },
      unit: 'rem',
      expressions: { '4:7': { css: 'clamp(1rem, 4vw, 2rem)', resolved: 16 } }
    }
    const page = { name: 'Space/page', type: 'FLOAT' as const }
    variable(graph, '4:70', '5:10', { ...page, valuesByMode: { '4:7': 16, '4:8': 16 }, ...css })

    const opened = await reopen(graph)
    const token = opened.variables.get('5:10')
    const theme = opened.variableCollections.get('4:70')
    expect(token).toMatchObject(css)
    // Modes also have the place that the file gives them.
    expect(theme?.modes).toMatchObject([{ ...modes[0], condition: undefined }, dark])
    expect(theme?.modeAttribute).toBe('data-scheme')
    expect([token?.pluginData, theme?.pluginData]).toEqual([undefined, undefined])
  })
})

describe('the modes of a collection', () => {
  async function savedModes(graph: SceneGraph) {
    const opened = await reopen(graph)
    const [theme] = opened.variableCollections.values()
    const byDefault = theme.modes.find(({ modeId }) => modeId === theme.defaultModeId)
    return { byDefault: byDefault?.name, all: theme.modes.map(({ name }) => name) }
  }

  /** Two modes with the places that a file gave them, and a new one that has none yet. */
  function savedTheme(): SceneGraph {
    const graph = new SceneGraph()
    collection(graph, 'theme', [
      { modeId: 'light', name: 'Light', sortPosition: 'm' },
      { modeId: 'dark', name: 'Dark', sortPosition: 'q' }
    ])
    graph.addMode('theme', 'contrast', 'Contrast')
    graph.createVariable('Gap', 'FLOAT', 'theme', 4)
    return graph
  }

  test('are saved in their order', async () => {
    expect(await savedModes(savedTheme())).toEqual({
      byDefault: 'Light',
      all: ['Light', 'Dark', 'Contrast']
    })
  })

  test('begin with the default one, in a new collection and in one of a file', async () => {
    const saved = savedTheme()
    saved.setDefaultMode('theme', 'dark')
    const all = ['Dark', 'Light', 'Contrast']
    expect(await savedModes(saved)).toEqual({ byDefault: 'Dark', all })

    const graph = new SceneGraph()
    const { id } = graph.createCollection('Theme')
    graph.addMode(id, 'dark', 'Dark')
    const surface = graph.createVariable('Surface', 'COLOR', id, color(1, 1, 1))
    surface.valuesByMode.dark = color(0, 0, 0)
    graph.setDefaultMode(id, 'dark')
    expect(await savedModes(graph)).toEqual({ byDefault: 'Dark', all: ['Dark', 'Mode 1'] })
  })

  test('have their places back when removing one is undone', async () => {
    const graph = new SceneGraph()
    const modes = ['a', 'b', 'c'].map((id) => ({ modeId: id, name: id, sortPosition: id }))
    collection(graph, 'theme', modes)
    graph.createVariable('Gap', 'FLOAT', 'theme', 4)
    const editor = createEditor({ graph })
    editor.removeMode('theme', 'b')
    const left = graph.variableCollections.get('theme')?.modes.map(({ modeId }) => modeId)
    expect(left).toEqual(['a', 'c'])
    editor.undo.undo()
    expect(await savedModes(graph)).toEqual({ byDefault: 'a', all: ['a', 'b', 'c'] })
  })

  test('are still the ones that a layer sets for what is inside it', async () => {
    const graph = new SceneGraph()
    collection(graph, '4:55', [
      { modeId: '4:1', name: 'Light' },
      { modeId: '4:2', name: 'Dark' }
    ])
    const valuesByMode = { '4:1': color(1, 1, 1), '4:2': color(0, 0, 0) }
    variable(graph, '4:55', '5:1', { name: 'Background', type: 'COLOR', valuesByMode })
    const dark = add(graph, 'FRAME', 'Dark', { variableModes: { '4:55': '4:2' } })
    add(graph, 'RECTANGLE', 'Inside', {}, dark)

    const opened = await reopen(graph)
    expect(opened.variables.get('5:1')?.valuesByMode).toEqual(valuesByMode)
    expect(named(opened, 'Dark').variableModes).toEqual({ '4:55': '4:2' })
    const inside = named(opened, 'Inside')
    expect(opened.resolveColorVariableForNode(inside.id, '5:1')).toEqual(color(0, 0, 0))
  })
})

// Saving a file that was only opened gives that file back, so this one is edited.
test.if(runsHeavyTests)(
  'the variables of a large library are the same after an edit elsewhere',
  async () => {
    const graph = await parseFixture('material3.fig')
    const about = ({ variables }: SceneGraph) =>
      Array.from(variables.values(), (each) =>
        pick(each, ['id', 'name', 'description', 'hiddenFromPublishing', 'scopes', 'codeSyntax'])
      )
    const before = structuredClone(about(graph))
    expect(before.some(({ codeSyntax }) => codeSyntax)).toBe(true)
    expect(before.some(({ description }) => description)).toBe(true)
    const used = [...graph.variableCollections.values()].filter((each) => each.variableIds.length)
    graph.updateNode(graph.getPages()[0].id, { name: 'Edited' })

    const opened = await reopen(graph)
    expect(opened.getPages()[0].name).toBe('Edited')
    expect(about(opened)).toEqual(before)
    for (const { id } of used) expect(opened.variableCollections.has(id)).toBe(true)
  },
  120_000
)

test('the data that plugins keep in layers says which plugin, as the graph writes it', async () => {
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const [card, dot] = [api.createFrame(), api.createRectangle()]
  card.name = 'Card'
  dot.name = 'Dot'
  card.setPluginData('one', '1')
  card.setPluginData('two', '2')
  dot.setPluginData('three', '3')

  const opened = await reopen(graph)
  const dataOf = (name: string) => named(opened, name).pluginData
  const pluginId = named(graph, 'Card').pluginData[0].pluginId
  expect(pluginId).not.toBe('')
  expect(dataOf('Card')).toEqual(
    expect.arrayContaining([
      { pluginId, key: 'one', value: '1' },
      { pluginId, key: 'two', value: '2' }
    ])
  )
  expect(dataOf('Dot')).toContainEqual({ pluginId, key: 'three', value: '3' })
})
