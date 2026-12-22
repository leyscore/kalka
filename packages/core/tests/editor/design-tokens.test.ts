import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { doAndUndo } from '#core-tests/helpers/stage'

import { createEditor } from '@kalka/core/editor'
import {
  getSharedStyles,
  SceneGraph,
  type Effect,
  type NodeType,
  type SceneNode,
  type Variable,
  type VariableType,
  type VariableValue
} from '@kalka/scene-graph'

import {
  defaultTokenImportOptions,
  exportDesignTokens,
  planTokenImport,
  readDesignTokens,
  type DesignTokenSourceFile
} from '#core/io/formats/design-tokens'

const white = { r: 1, g: 1, b: 1, a: 1 }
const blue = { r: 0, g: 0.4, b: 0.8, a: 1 }

type Making = [name: string, type: VariableType, value: VariableValue, more?: Partial<Variable>]

/** A document with a collection called Theme, whose first mode is Light. */
function themed(...variables: Making[]) {
  const graph = new SceneGraph()
  const theme = graph.createCollection('Theme')
  graph.renameMode(theme.id, theme.defaultModeId, 'Light')
  const add = (...[name, type, value, more = {}]: Making) =>
    Object.assign(graph.createVariable(name, type, theme.id, value), more)
  return {
    graph,
    theme,
    light: theme.defaultModeId,
    add,
    made: variables.map((each) => add(...each))
  }
}

/** A layer that is a style, saved with an id of its own as an opened file has it. */
function addStyle(graph: SceneGraph, type: NodeType, look: Partial<SceneNode>) {
  const node = graph.createNode(type, graph.getPages()[0].id, { internalOnly: true, ...look })
  graph.setNodeFieldsRaw(node.id, { source: { ...node.source, id: `style:${node.name}` } })
}

/** Every kind of token at once, with an alias, a second mode, and a text style. */
function brand() {
  const { graph, theme, light, add } = themed()
  const dark = expectDefined(graph.createMode(theme.id, 'Dark'))
  const primitives = graph.createCollection('Primitives')
  const { id: aliasId } = graph.createVariable('Blue/500', 'COLOR', primitives.id, blue)
  add('Accent', 'COLOR', { aliasId }).valuesByMode[dark] = white
  add('Space/Gutter', 'FLOAT', 24, {
    unit: 'rem',
    expressions: { [light]: { css: 'clamp(1rem, 4vw, 1.5rem)', resolved: 24 } }
  })
  add('Flags/Rounded', 'BOOLEAN', true)
  add('Motion/Fast', 'FLOAT', 150, { unit: 'ms' })
  const family = add('Font/Body', 'STRING', 'Inter', { scopes: ['FONT_FAMILY'] })
  addStyle(graph, 'TEXT', {
    name: 'Heading/H1',
    fontFamily: 'Inter',
    fontWeight: 700,
    fontSize: 32,
    lineHeight: 40,
    textCase: 'UPPER',
    sharedStyleType: 'TEXT',
    boundVariables: { fontFamily: family.id }
  })
  return graph
}

/** The files a document is exported to, after `edit` has had its way with the styles. */
const filesOf = (graph: SceneGraph, edit = (styles: string) => styles): DesignTokenSourceFile[] =>
  exportDesignTokens(graph).files.map(({ path, content }) => {
    const text = JSON.stringify(content)
    return { path, text: path === 'styles.tokens.json' ? edit(text) : text }
  })

function planOf(graph: SceneGraph, files: DesignTokenSourceFile[]) {
  const tokens = readDesignTokens(files)
  return planTokenImport(graph, tokens, defaultTokenImportOptions(graph, tokens))
}

function importInto(graph: SceneGraph, files: DesignTokenSourceFile[]) {
  const plan = planOf(graph, files)
  createEditor({ graph }).importDesignTokens(plan)
  return plan
}

const named = (graph: SceneGraph, name: string) =>
  expectDefined(
    [...graph.variables.values()].find((each) => each.name === name),
    name
  )
const styleOf = (graph: SceneGraph, type: 'text' | 'effect') =>
  expectDefined(graph.getNode(getSharedStyles(graph, type)[0].nodeId))

describe('importing design tokens', () => {
  test('that Kalka exported gives the document they came from', () => {
    const graph = new SceneGraph()
    expect(importInto(graph, filesOf(brand())).counts).toEqual({ added: 7, updated: 0, skipped: 0 })

    const theme = [...graph.variableCollections.values()].find(({ name }) => name === 'Theme')
    expect(theme?.modes.map(({ name }) => name)).toEqual(['Light', 'Dark'])
    const [light, dark] = theme?.modes.map(({ modeId }) => modeId) ?? []
    const expected: Record<string, Partial<Variable>> = {
      Accent: {
        valuesByMode: { [light]: { aliasId: named(graph, 'Blue/500').id }, [dark]: white }
      },
      'Space/Gutter': {
        unit: 'rem',
        valuesByMode: { [light]: 24 },
        expressions: { [light]: { css: 'clamp(1rem, 4vw, 1.5rem)', resolved: 24 } }
      },
      // Written in seconds for Figma, read back into milliseconds.
      'Motion/Fast': { unit: 'ms', valuesByMode: { [light]: 150 } },
      'Flags/Rounded': { type: 'BOOLEAN', valuesByMode: { [light]: true } }
    }
    for (const [name, variable] of Object.entries(expected))
      expect(named(graph, name)).toMatchObject(variable)
    // The case of the letters is not in the value of a token, only in what Kalka adds to it.
    expect(styleOf(graph, 'text')).toMatchObject({
      name: 'Heading/H1',
      fontSize: 32,
      lineHeight: 40,
      fontWeight: 700,
      textCase: 'UPPER',
      boundVariables: { fontFamily: named(graph, 'Font/Body').id }
    })
  })

  test('is one step to undo', () => {
    const graph = new SceneGraph()
    const editor = createEditor({ graph })
    const plan = planOf(graph, filesOf(brand()))
    const counts = () => [
      graph.variableCollections.size,
      graph.variables.size,
      getSharedStyles(graph, 'text').length
    ]
    expect(doAndUndo(editor, counts, () => editor.importDesignTokens(plan))).toEqual([2, 6, 1])
    editor.undoAction()
    expect(counts()).toEqual([0, 0, 0])
  })

  test('changes the variables with the same name and adds the others', () => {
    const { graph, theme, light, made } = themed(['Accent', 'COLOR', white], ['Kept', 'FLOAT', 3])
    expect(importInto(graph, filesOf(brand())).counts).toMatchObject({ added: 6, updated: 1 })
    expect(made.map(({ id }) => graph.variables.get(id)?.valuesByMode[light])).toEqual([
      { aliasId: named(graph, 'Blue/500').id },
      3
    ])
    expect(theme.modes.map(({ name }) => name)).toEqual(['Light', 'Dark'])
  })

  test('skips a token when the variable it names is of another type', () => {
    const { graph, light, made } = themed(['Accent', 'FLOAT', 4])
    expect(importInto(graph, filesOf(brand())).skipped).toContainEqual({
      name: 'Accent',
      collection: 'Theme',
      reason: 'type-mismatch'
    })
    expect(made[0].valuesByMode[light]).toBe(4)
  })

  test('from another tool changes the value and nothing that tool does not know', () => {
    const own: Partial<Variable> = { unit: 'rem', scopes: ['GAP'], codeSyntax: { WEB: '--space' } }
    const { graph, light, made } = themed(['Space', 'FLOAT', 16, own])
    const text = JSON.stringify({ Space: { $type: 'number', $value: 24 } })
    importInto(graph, [{ path: 'Theme/Light.tokens.json', text }])
    expect(made[0]).toMatchObject({ ...own, valuesByMode: { [light]: 24 } })
  })
})

// The value of a token is edited elsewhere, and what Kalka added to it stays as it was.
describe('importing a style edited in another tool', () => {
  const edit = (from: string, to: string) => (styles: string) => {
    expect(styles).toContain(from)
    return styles.replace(from, to)
  }

  test('changes the layers that use it', () => {
    const graph = brand()
    const [{ id: textStyleId }] = getSharedStyles(graph, 'text')
    const title = graph.createNode('TEXT', graph.getPages()[0].id, { fontSize: 32, textStyleId })
    const files = filesOf(brand(), edit('"fontSize":{"value":32', '"fontSize":{"value":40'))
    importInto(graph, files)
    expect(graph.getNode(title.id)).toMatchObject({ fontSize: 40, textStyleId })
  })

  test('changes the shadow that was edited, between effects that were not', () => {
    const effect = (type: Effect['type'], radius: number): Effect => ({
      type,
      radius,
      color: { r: 0, g: 0, b: 0, a: 0.25 },
      offset: { x: 0, y: type === 'DROP_SHADOW' ? 4 : 0 },
      spread: 0,
      visible: true
    })
    const source = new SceneGraph()
    addStyle(source, 'RECTANGLE', {
      name: 'Card',
      sharedStyleType: 'EFFECT',
      effects: [effect('DROP_SHADOW', 12), effect('LAYER_BLUR', 6), effect('DROP_SHADOW', 2)]
    })
    const graph = new SceneGraph()
    importInto(graph, filesOf(source, edit('"blur":{"value":12', '"blur":{"value":20')))
    expect(styleOf(graph, 'effect').effects.map(({ type, radius }) => [type, radius])).toEqual([
      ['DROP_SHADOW', 20],
      ['LAYER_BLUR', 6],
      ['DROP_SHADOW', 2]
    ])
  })
})
