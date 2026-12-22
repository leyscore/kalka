import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import {
  defaultTokenImportOptions,
  planTokenImport,
  readDesignTokens,
  type DesignTokenSourceFile
} from '#core/io/formats/design-tokens'

/** Reads files given as their path and content; text stands for itself, the rest for its JSON. */
function read(contents: Record<string, unknown>) {
  const sources: DesignTokenSourceFile[] = []
  for (const [path, content] of Object.entries(contents)) {
    sources.push({ path, text: typeof content === 'string' ? content : JSON.stringify(content) })
  }
  return readDesignTokens(sources)
}

type Bundle = ReturnType<typeof read>

/** Each collection as its name and its modes, the default one starred. */
const outline = ({ collections }: Bundle) =>
  collections.map(({ name, modes }) => {
    const names = modes.map((mode) => mode.name + (mode.isDefault ? '*' : ''))
    return `${name}: ${names.join(', ')}`
  })

/** The names of the tokens in each mode of a collection. */
const tokens = ({ collections }: Bundle, collection = 0) =>
  collections[collection].modes.map((mode) => mode.tokens.map(({ name }) => name))

/** The plan for one file of tokens brought into an empty document. */
function planned(content: Record<string, unknown>) {
  const graph = new SceneGraph()
  const bundle = read({ 'Kit/Only.tokens.json': content })
  return planTokenImport(graph, bundle, defaultTokenImportOptions(graph, bundle))
}

const number = ($value: unknown) => ({ $type: 'number', $value })
const color = ($value: unknown) => ({ $type: 'color', $value })
const px = (value: number) => ({ value, unit: 'px' })

/** The alias a variable gets to another one of the same plan. */
const link = (collection: number, variable: number) => ({
  kind: 'alias' as const,
  target: { kind: 'planned' as const, collection, variable }
})

/** How Figma says which variable an alias it exports is. */
const figmaAlias = (targetVariableSetName: string, targetVariableName: string) => ({
  'com.figma.aliasData': { targetVariableSetName, targetVariableName }
})

describe('the collections token files make', () => {
  test('a folder is a collection, and each file in it a mode', () => {
    const palette = { sky: { $type: 'color', day: { $value: '#88ccff' } } }
    const bundle = read({ 'Sky/Noon.tokens.json': palette, 'Sky/Dusk.tokens.json': palette })
    expect(outline(bundle)).toEqual(['Sky: Noon*, Dusk'])
    expect(tokens(bundle)).toEqual([['sky/day'], ['sky/day']])
  })

  test('a resolver’s sets and modifiers are a collection each, in the order it gives', () => {
    const bundle = read({
      'app.resolver.json': {
        version: '2025-11-01',
        modifiers: {
          Density: {
            contexts: { roomy: [{ $ref: 'roomy.json' }], tight: [{ $ref: 'tight.json' }] },
            default: 'tight'
          }
        },
        sets: { Base: { sources: [{ $ref: 'base.json' }] } },
        resolutionOrder: [{ $ref: '#/sets/Base' }, { $ref: '#/modifiers/Density' }]
      },
      'base.json': { unit: number(4) },
      'roomy.json': { gap: number('{unit}') },
      'tight.json': { gap: number(2) }
    })
    expect(outline(bundle)).toEqual(['Base: Mode 1*', 'Density: roomy, tight*'])
    expect(tokens(bundle, 1)).toEqual([['gap'], ['gap']])
  })

  test('a file a resolver names in a folder is found when picked without it', () => {
    const bundle = read({
      'app.resolver.json': {
        version: '2025-11-01',
        sets: { Base: { sources: [{ $ref: 'Base/All values.tokens.json' }] } },
        resolutionOrder: [{ $ref: '#/sets/Base' }]
      },
      'All values.tokens.json': { unit: number(4) }
    })
    expect(bundle.issues).toBeEmpty()
    expect(tokens(bundle)).toEqual([['unit']])
  })

  const blue = { blue: color('#0a84ff') }
  const day = { accent: color('{blue}') }
  const night = { accent: color('#fafafa') }
  const theme = (name: string, own: string) => ({
    name,
    group: 'Mood',
    selectedTokenSets: { palette: 'source', [own]: 'enabled' }
  })
  const $themes = [theme('Day', 'day'), theme('Night', 'night')]

  test.each([
    ['in one file', { 'all.json': { palette: blue, day, night, $themes } }],
    [
      'in a file of their own',
      {
        'kit/$themes.json': $themes,
        'kit/$metadata.json': { tokenSetOrder: ['palette', 'day', 'night'] },
        'kit/palette.json': blue,
        'kit/day.json': day,
        'kit/night.json': night
      }
    ]
  ])('themes of Tokens Studio %s are modes of their group', (_, contents) => {
    const bundle = read(contents)
    expect(bundle.issues).toBeEmpty()
    expect(outline(bundle)).toEqual(['palette: Mode 1*', 'Mood: Day*, Night'])
    const values = bundle.collections[1].modes.map((mode) => mode.tokens.map(({ value }) => value))
    expect(values).toEqual([['{blue}'], ['#fafafa']])
  })

  test('a file that cannot be read is named, and does not stop the others', () => {
    const bundle = read({ 'cut.json': '{ "gap": ', 'whole.tokens.json': { gap: number(4) } })
    expect(bundle.issues).toEqual([{ kind: 'invalid-file', file: 'cut.json' }])
    expect(tokens(bundle)).toEqual([['gap']])
  })
})

describe('the variables they are planned as', () => {
  test('lengths, weights, durations and colors are in the units of the canvas', () => {
    const [{ variables }] = planned({
      inset: { $type: 'dimension', $value: { value: 1.5, unit: 'rem' } },
      heavy: { $type: 'fontWeight', $value: 'semi-bold' },
      blink: { $type: 'duration', $value: { value: 0.2, unit: 's' } },
      snap: { $type: 'duration', $value: { value: 90, unit: 'ms' } },
      leaf: color({ colorSpace: 'oklch', components: [0.6, 0.15, 145] })
    }).collections
    const [inset, heavy, blink, snap, leaf] = variables
    expect(inset).toMatchObject({ type: 'FLOAT', unit: 'rem', values: [{ value: 24 }] })
    expect(heavy).toMatchObject({ scopes: ['FONT_STYLE'], values: [{ value: 600 }] })
    expect(blink).toMatchObject({ unit: 's', values: [{ value: 0.2 }] })
    expect(snap).toMatchObject({ unit: 'ms', values: [{ value: 90 }] })
    expect(leaf.type).toBe('COLOR')
    const [painted] = leaf.values
    if (painted?.kind !== 'literal' || typeof painted.value !== 'object') {
      throw new Error('The color was not converted')
    }
    const { r, g, b } = painted.value
    expect(g).toBeGreaterThan(r)
    expect(g).toBeGreaterThan(b)
  })

  test('an alias without a type has the type of the token it stands for', () => {
    const [{ variables }] = planned({ link: { $value: '{ink}' }, ink: color('#111') }).collections
    expect(variables.map(({ name, type }) => `${name} ${type}`)).toEqual([
      'link COLOR',
      'ink COLOR'
    ])
    expect(variables[0].values).toEqual([link(0, 1)])
  })

  test('a group with a value of its own is named without its $root', () => {
    const [{ variables }] = planned({
      radius: { $type: 'number', $root: { $value: 8 }, round: { $value: '{radius.$root}' } }
    }).collections
    expect(variables.map(({ name }) => name)).toEqual(['radius', 'radius/round'])
    expect(variables[1].values).toEqual([link(0, 0)])
  })

  test('a shadow is an effect style, and other composite values are skipped', () => {
    const shadow = { color: '#0003', offsetX: px(1), offsetY: px(6), blur: px(9), spread: px(2) }
    const plan = planned({
      edge: { $type: 'border', $value: { color: '#000', width: px(1), style: 'solid' } },
      float: { $type: 'shadow', $value: shadow }
    })
    // It never got as far as being in a collection.
    expect(plan.skipped).toEqual([
      { name: 'edge', collection: undefined, reason: 'unsupported-type' }
    ])
    expect(plan.styles).toMatchObject([{ kind: 'EFFECT', name: 'float' }])
    expect(plan.styles[0].fields).toMatchObject({
      effects: [{ type: 'DROP_SHADOW', offset: { x: 1, y: 6 }, radius: 9, spread: 2 }]
    })
  })
})

describe('what they join in the document', () => {
  test('a collection goes into the document’s one of its name, never a library’s', () => {
    const graph = new SceneGraph()
    graph.createCollection('Shared').key = 'a-library-key'
    const own = graph.createCollection('Local')
    const bundle = read({
      'Shared/One.tokens.json': { a: number(1) },
      'Local/One.tokens.json': { b: number(2) }
    })
    const targets = defaultTokenImportOptions(graph, bundle).collections.map(({ target }) => target)
    expect(targets).toEqual([
      { kind: 'new', name: 'Shared' },
      { kind: 'existing', collectionId: own.id }
    ])
  })

  test('an alias into a name two collections share is to the first that has it', () => {
    const bundle = read({
      'one/Palette/Only.tokens.json': { ink: color('#111111') },
      'two/Palette/Only.tokens.json': { paper: color('#eeeeee'), line: color('#cccccc') },
      'Roles/Only.tokens.json': {
        text: { ...color('{ink}'), $extensions: figmaAlias('Palette', 'ink') }
      }
    })
    const [first, second, roles] = bundle.collections
    first.name = 'Palette'
    second.name = 'Palette'
    const graph = new SceneGraph()
    const plan = planTokenImport(graph, bundle, defaultTokenImportOptions(graph, bundle))
    expect(roles.name).toBe('Roles')
    expect(plan.collections[2].variables[0].values).toEqual([link(0, 0)])
  })

  test('an alias into a collection left out is skipped, whatever has its name elsewhere', () => {
    const graph = new SceneGraph()
    const other = graph.createCollection('Unrelated')
    graph.createVariable('ink/900', 'COLOR', other.id, { r: 0, g: 1, b: 0, a: 1 })
    const bundle = read({
      'Palette/Only.tokens.json': { ink: { 900: color('#111111') } },
      'Roles/Only.tokens.json': {
        text: { ...color('{ink.900}'), $extensions: figmaAlias('Palette', 'ink/900') }
      }
    })
    const options = defaultTokenImportOptions(graph, bundle)
    options.collections[0].target = { kind: 'skip' }
    expect(planTokenImport(graph, bundle, options).skipped).toEqual([
      { name: 'text', collection: 'Roles', reason: 'missing-alias' }
    ])
  })
})
