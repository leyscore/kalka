import { describe, expect, test } from 'bun:test'

import { effect, INK } from '#core-tests/helpers/canvas/stage'

import {
  SceneGraph,
  type SceneNode,
  type Variable,
  type VariableType,
  type VariableValue
} from '@kalka/scene-graph'

import { exportDesignTokens, RESOLVER_FILE, STYLES_FILE } from '#core/io/formats/design-tokens'

/** The files a document exports to, as their content by path. */
function exported(graph: SceneGraph): Record<string, Record<string, unknown>> {
  const { files } = exportDesignTokens(graph)
  return Object.fromEntries(files.map(({ path, content }) => [path, content]))
}

/** A collection with a mode for each name, the first being its default. */
function collection(graph: SceneGraph, name: string, modes: [string, ...string[]]) {
  const { id, defaultModeId } = graph.createCollection(name)
  graph.renameMode(id, defaultModeId, modes[0])
  const added = modes.slice(1).map((mode) => graph.createMode(id, mode))
  return { id, modeIds: [defaultModeId, ...added.filter((mode) => mode !== undefined)] }
}

/** A style as a document keeps it: a layer off the canvas, set the way the style sets one. */
function style(graph: SceneGraph, props: Partial<SceneNode>) {
  const type = props.sharedStyleType === 'TEXT' ? 'TEXT' : 'RECTANGLE'
  const { id } = graph.createNode(type, graph.getPages()[0].id, { ...props, internalOnly: true })
  graph.editNodeRaw(id, (draft) => {
    draft.source = { ...structuredClone(draft.source), id: `style:${id}` }
  })
}

/** One collection with one variable in one mode, and the token that variable is written as. */
function token(
  name: string,
  type: VariableType,
  value: VariableValue,
  set: Partial<Variable> = {}
): Record<string, unknown> {
  const graph = new SceneGraph()
  const { id } = collection(graph, 'Kit', ['Only'])
  Object.assign(graph.createVariable(name, type, id, value), set)
  const { $extensions, ...tokens } = exported(graph)['Kit/Only.tokens.json']
  expect($extensions).toBeDefined()
  return tokens
}

const kalka = (extension: Record<string, unknown>) => ({ 'design.kalka': extension })
const px = (value: number) => ({ value, unit: 'px' })

describe('the files a document’s tokens are written to', () => {
  /** Colors in one mode, roles in two, and a style. */
  function themed() {
    const graph = new SceneGraph()
    const palette = collection(graph, 'Palette', ['Only'])
    const ink = graph.createVariable('Ink/900', 'COLOR', palette.id, INK)
    const roles = collection(graph, 'Roles', ['Day', 'Night'])
    const text = graph.createVariable('Text', 'COLOR', roles.id, { aliasId: ink.id })
    text.description = 'Body copy'
    text.valuesByMode[roles.modeIds[1]] = { r: 1, g: 1, b: 1, a: 0.5 }
    style(graph, { name: 'Raised', sharedStyleType: 'EFFECT', effects: [effect('DROP_SHADOW')] })
    return graph
  }

  test('are one per mode, one for the styles, and the resolver', () => {
    const paths = ['Palette/Only', 'Roles/Day', 'Roles/Night'].map((path) => `${path}.tokens.json`)
    expect(Object.keys(exported(themed()))).toEqual([...paths, STYLES_FILE, RESOLVER_FILE])
  })

  test('hold the values of their mode, and say which mode that is', () => {
    const { 'Roles/Day.tokens.json': day, 'Roles/Night.tokens.json': night } = exported(themed())
    const alias = { targetVariableName: 'Ink/900', targetVariableSetName: 'Palette' }
    expect(day).toEqual({
      $extensions: kalka({ collection: 'Roles', mode: 'Day', default: true }),
      Text: {
        $type: 'color',
        $value: '{Ink.900}',
        $description: 'Body copy',
        $extensions: { 'com.figma.aliasData': alias }
      }
    })
    const halfWhite = { colorSpace: 'srgb', components: [1, 1, 1], alpha: 0.5, hex: '#ffffff' }
    expect(night).toEqual({
      $extensions: kalka({ collection: 'Roles', mode: 'Night', default: false }),
      Text: { $type: 'color', $value: halfWhite, $description: 'Body copy' }
    })
  })

  test('are put together by the resolver, which lets a mode be chosen', () => {
    const files = exported(themed())
    expect(files[RESOLVER_FILE]).toEqual({
      version: '2025-11-01',
      resolutionOrder: ['sets/Palette', 'modifiers/Roles', 'sets/Styles'].map((part) => ({
        $ref: `#/${part}`
      })),
      sets: {
        Palette: { sources: [{ $ref: 'Palette/Only.tokens.json' }] },
        Styles: { sources: [{ $ref: STYLES_FILE }] }
      },
      modifiers: {
        Roles: {
          default: 'Day',
          contexts: {
            Day: [{ $ref: 'Roles/Day.tokens.json' }],
            Night: [{ $ref: 'Roles/Night.tokens.json' }]
          }
        }
      }
    })
  })

  test.each([
    ['another name when the styles have a set too', true, ['Styles 2', 'Styles']],
    ['its name when there are no styles', false, ['Styles']]
  ])('give a collection called Styles %s', (_, withStyle, expected) => {
    const graph = new SceneGraph()
    const { id } = collection(graph, 'Styles', ['Only'])
    graph.createVariable('Gap', 'FLOAT', id, 4)
    if (withStyle) {
      style(graph, { name: 'Raised', sharedStyleType: 'EFFECT', effects: [effect('DROP_SHADOW')] })
    }
    expect(Object.keys(exported(graph)[RESOLVER_FILE].sets ?? {})).toEqual(expected)
  })
})

// The tokens Figma's own import takes, with what it would lose under a key of ours.
describe('the token a variable is written as', () => {
  test('a number is a length in pixels, whatever unit it is shown in', () => {
    expect(token('Gap', 'FLOAT', 8)).toEqual({ Gap: { $type: 'dimension', $value: px(8) } })
    expect(token('Gap', 'FLOAT', 24, { unit: 'rem' })).toEqual({
      Gap: { $type: 'dimension', $value: px(24), $extensions: kalka({ unit: 'rem' }) }
    })
  })

  test('a duration is in seconds', () => {
    expect(token('Motion/Slow', 'FLOAT', 400, { unit: 'ms' })).toEqual({
      Motion: {
        Slow: {
          $type: 'duration',
          $value: { value: 0.4, unit: 's' },
          $extensions: kalka({ unit: 'ms' })
        }
      }
    })
  })

  test('a boolean is a number marked as one', () => {
    const $extensions = { 'com.figma.type': 'boolean' }
    expect(token('On', 'BOOLEAN', true)).toEqual({
      On: { $type: 'number', $value: 1, $extensions }
    })
    expect(token('On', 'BOOLEAN', false)).toEqual({
      On: { $type: 'number', $value: 0, $extensions }
    })
  })

  test('a string for font families is a font family', () => {
    expect(token('Body', 'STRING', 'Lora', { scopes: ['FONT_FAMILY'] })).toEqual({
      Body: {
        $type: 'fontFamily',
        $value: 'Lora',
        $extensions: kalka({ scopes: ['FONT_FAMILY'] })
      }
    })
  })

  test('a name with a dot, which would split it, is kept beside one without', () => {
    expect(token('Scale 1.2', 'FLOAT', 1.2)).toEqual({
      'Scale 1-2': {
        $type: 'dimension',
        $value: px(1.2),
        $extensions: kalka({ name: 'Scale 1.2' })
      }
    })
  })

  test('a name others are grouped under is the root of its group', () => {
    const graph = new SceneGraph()
    const { id } = collection(graph, 'Kit', ['Only'])
    graph.createVariable('Gap', 'FLOAT', id, 16)
    graph.createVariable('Gap/Tight', 'FLOAT', id, 6)
    expect(exported(graph)['Kit/Only.tokens.json'].Gap).toEqual({
      $root: { $type: 'dimension', $value: px(16) },
      Tight: { $type: 'dimension', $value: px(6) }
    })
  })
})

describe('the token a style is written as', () => {
  test('text is typography, with a reference to the variable that sets a part of it', () => {
    const graph = new SceneGraph()
    const { id } = collection(graph, 'Kit', ['Only'])
    const family = graph.createVariable('Font/Title', 'STRING', id, 'Lora')
    style(graph, {
      name: 'Title/Large',
      sharedStyleType: 'TEXT',
      fontFamily: 'Lora',
      fontWeight: 600,
      fontSize: 40,
      lineHeight: 60,
      letterSpacing: -1,
      boundVariables: { fontFamily: family.id }
    })
    expect(exported(graph)[STYLES_FILE].Title).toMatchObject({
      Large: {
        $type: 'typography',
        $value: {
          fontFamily: '{Font.Title}',
          fontWeight: 600,
          fontSize: px(40),
          lineHeight: 1.5,
          letterSpacing: px(-1)
        }
      }
    })
  })

  test('a shadow is a shadow', () => {
    const graph = new SceneGraph()
    const color = { ...INK, a: 0.2 }
    const cast = effect('DROP_SHADOW', { color, offset: { x: 1, y: 6 }, radius: 18, spread: 2 })
    style(graph, { name: 'Raised', sharedStyleType: 'EFFECT', effects: [cast] })
    expect(exported(graph)[STYLES_FILE].Raised).toEqual({
      $type: 'shadow',
      $value: {
        color: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.2, hex: '#000000' },
        offsetX: px(1),
        offsetY: px(6),
        blur: px(18),
        spread: px(2)
      }
    })
  })
})
