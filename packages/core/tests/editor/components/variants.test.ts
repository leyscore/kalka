import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { at, component, doAndUndo, stage, words, type Drawing } from '#core-tests/helpers/stage'

import type { SceneNode } from '@kalka/scene-graph'

type Values = Record<string, string>

const nameOf = (values: Values) =>
  Object.entries(values)
    .map(([property, value]) => `${property}=${value}`)
    .join(', ')

/** A set with these properties, whose variants are the given values of each, in order. */
function setOf(
  properties: Record<string, string[]>,
  variants: string[][],
  look: Partial<SceneNode> = {},
  size = at(0, 0, 100, 40)
) {
  const names = Object.keys(properties)
  const drawings = variants.map((values, i): Drawing => {
    const own = Object.fromEntries(names.map((name, order) => [name, values[order]]))
    return component(values.join('/'), { ...size, x: i * 140, componentPropertyValues: own })
  })
  const set: Drawing = {
    type: 'COMPONENT_SET',
    look: {
      name: 'Set',
      componentPropertyDefinitions: names.map((name) => ({
        id: `variant:${name}`,
        name,
        type: 'VARIANT',
        defaultValue: properties[name][0],
        variantOptions: properties[name]
      })),
      ...look
    },
    inside: drawings
  }
  const drawn = stage([set])
  const { editor, id, layer } = drawn
  for (const { look: made } of drawings)
    editor.graph.updateNode(id(made.name ?? ''), {
      name: nameOf(made.componentPropertyValues ?? {})
    })
  const setId = id('Set')
  return {
    ...drawn,
    setId,
    /** What the set offers and the variants it has, by the name each one has. */
    seen: () => ({
      options: layer('Set').componentPropertyDefinitions.map((each) => [
        each.name,
        each.defaultValue,
        ...(each.variantOptions ?? [])
      ]),
      variants: editor.graph.getChildren(setId).map(({ name }) => name)
    }),
    values: (name: string) => ({ ...layer(name).componentPropertyValues })
  }
}

const buttons = () =>
  setOf({ Type: ['Primary', 'Secondary'], Size: ['Small', 'Large'] }, [
    ['Primary', 'Small'],
    ['Primary', 'Large'],
    ['Secondary', 'Small']
  ])

describe('an instance', () => {
  test('changes to the exact variant, and to none when the set has not drawn it', () => {
    const { editor, page, id } = buttons()
    const instance = expectDefined(editor.graph.createInstance(id('Primary/Small'), page))
    const offered = (property: string) =>
      Object.fromEntries(
        editor
          .getVariantOptionAvailability(instance.id, property)
          .map(({ value, available }) => [value, available])
      )
    expect(offered('Size')).toEqual({ Small: true, Large: true })
    editor.setInstanceComponentProperty(instance.id, 'variant:Size', 'Large')
    expect(instance.componentId).toBe(id('Primary/Large'))

    expect(offered('Type')).toEqual({ Primary: true, Secondary: false })
    expect(editor.switchInstanceVariant(instance.id, 'Type', 'Secondary')).toEqual({
      kind: 'unavailable',
      requested: { Type: 'Secondary', Size: 'Large' }
    })
    expect(instance.componentId).toBe(id('Primary/Large'))
  })
})

describe('the properties of a set', () => {
  type Set = ReturnType<typeof buttons>
  const type = ['Type', 'Primary', 'Primary', 'Secondary']
  const size = ['Size', 'Small', 'Small', 'Large']
  const names = [
    'Type=Primary, Size=Small',
    'Type=Primary, Size=Large',
    'Type=Secondary, Size=Small'
  ]
  const renamed = (from: RegExp, to: string) => names.map((name) => name.replace(from, to))

  test.each<[string, (set: Set) => unknown, string[][], string[]]>([
    [
      'a new name',
      ({ editor, setId }) => editor.renamePropertyDefinition(setId, 'variant:Size', 'Density'),
      [type, ['Density', ...size.slice(1)]],
      renamed(/Size/, 'Density')
    ],
    [
      'a new name for a value',
      ({ editor, setId }) => editor.renameVariantValue(setId, 'variant:Size', 'Small', 'Compact'),
      [type, ['Size', 'Compact', 'Compact', 'Large']],
      renamed(/Small/, 'Compact')
    ],
    [
      'one more',
      ({ editor, setId }) => editor.addPropertyDefinition(setId, 'State', 'VARIANT', 'Enabled'),
      [type, size, ['State', 'Enabled', 'Enabled']],
      renamed(/$/, ', State=Enabled')
    ],
    [
      'another order',
      ({ editor, setId }) =>
        editor.reorderPropertyDefinitions(setId, ['variant:Size', 'variant:Type']),
      [size, type],
      ['Size=Small, Type=Primary', 'Size=Large, Type=Primary', 'Size=Small, Type=Secondary']
    ],
    [
      'another order of values, whose first is the default',
      ({ editor, setId }) => editor.reorderVariantValues(setId, 'variant:Size', ['Large', 'Small']),
      [type, ['Size', 'Large', 'Large', 'Small']],
      names
    ]
  ])('%s: in every variant, and undone at once', (_what, change, options, variants) => {
    const set = buttons()
    const seen = doAndUndo(set.editor, set.seen, () => expect(change(set)).toBeTruthy())
    expect(seen).toEqual({ options, variants })
    const written = ['Primary/Small', 'Primary/Large', 'Secondary/Small'].map((each) =>
      set.values(each)
    )
    const read = variants.map((name) =>
      Object.fromEntries(name.split(', ').map((part) => part.split('=')))
    )
    expect(written).toEqual(read)
  })

  test('one less: gone from every variant, and back with its values', () => {
    const { editor, setId, seen, values } = buttons()
    const added = expectDefined(editor.addPropertyDefinition(setId, 'State', 'VARIANT', 'Enabled'))
    const { options } = doAndUndo(editor, seen, () => {
      expect(editor.removePropertyDefinition(setId, added)).toBe(true)
    })
    expect(options).toEqual([type, size])
    expect(values('Primary/Small')).toEqual({ Type: 'Primary', Size: 'Small' })
    editor.undoAction()
    expect(values('Primary/Small')).toEqual({ Type: 'Primary', Size: 'Small', State: 'Enabled' })
  })
})

describe('the values of a variant', () => {
  test('cannot be those of another one', () => {
    const { editor, setId, id, seen } = buttons()
    const before = seen()
    expect(editor.setVariantPropertyValue(id('Primary/Large'), 'variant:Size', 'Small')).toEqual({
      kind: 'conflict',
      componentIds: [id('Primary/Large'), id('Primary/Small')]
    })
    expect(seen()).toEqual(before)
    expect(editor.getComponentSetVariantConflicts(setId)).toEqual([])
  })

  test('can be new, and the one that nothing uses anymore goes away', () => {
    const { editor, id, seen } = buttons()
    const { options, variants } = doAndUndo(editor, seen, () => {
      const large = id('Primary/Large')
      expect(editor.setVariantPropertyValue(large, 'variant:Size', 'Medium')).toEqual({
        kind: 'changed'
      })
    })
    expect(options[1]).toEqual(['Size', 'Small', 'Small', 'Medium'])
    expect(variants[1]).toBe('Type=Primary, Size=Medium')
  })

  test('are checked for one that is missing and for two that are the same', () => {
    const { editor, setId, id } = buttons()
    const problems = ['', 'Small'].map((Size) => {
      editor.graph.updateNode(id('Primary/Large'), {
        componentPropertyValues: { Type: 'Primary', Size }
      })
      return editor.validateComponentSet(setId)
    })
    expect(problems).toEqual([
      [
        {
          kind: 'missing-value',
          propertyId: 'variant:Size',
          propertyName: 'Size',
          componentIds: [id('Primary/Large')]
        }
      ],
      [
        {
          kind: 'duplicate-combination',
          values: { Type: 'Primary', Size: 'Small' },
          componentIds: [id('Primary/Small'), id('Primary/Large')]
        }
      ]
    ])
  })
})

test('the default variant is the one nearest the top left', () => {
  const { editor, setId, id } = buttons()
  const chosen = () => editor.getDefaultVariantForComponentSet(setId)?.id
  expect(chosen()).toBe(id('Primary/Small'))
  editor.graph.updateNode(id('Primary/Small'), { x: 200, y: 200 })
  expect(chosen()).toBe(id('Primary/Large'))
})

test('a variant is copied into its set with its values, and removed, each undone at once', () => {
  const { editor, setId, id, seen } = buttons()
  const count = () => seen().variants.length
  let copy = ''
  const duplicated = doAndUndo(editor, count, () => {
    copy = editor.duplicateVariant(id('Primary/Small')) ?? ''
  })
  expect(duplicated).toBe(4)
  expect(editor.graph.getNode(copy)).toMatchObject({
    parentId: setId,
    componentPropertyValues: { Type: 'Primary', Size: 'Small' }
  })
  // It is for the person to give it other values.
  expect(editor.getComponentSetVariantConflicts(setId)).toHaveLength(1)
  expect(doAndUndo(editor, count, () => editor.removeVariant(copy))).toBe(3)
})

// Live Figma 126: Add variant on a standalone component and then on its set.
describe('adding a variant', () => {
  /** A component with a text property, and an instance of it, as on Figma's canvas. */
  const chip = () => {
    const drawn = stage([component('Chip', at(40, 40, 80, 32), words('Label', { text: 'Chip' }))])
    const { editor, page, id, layer } = drawn
    const property = expectDefined(editor.exposeComponentProperty(id('Label'), 'TEXT', 'Label'))
    const instance = expectDefined(editor.graph.createInstance(id('Chip'), page))
    editor.undo.clear()
    const parent = () => expectDefined(editor.graph.getNode(layer('Chip').parentId ?? ''))
    return { ...drawn, property, instance, parent }
  }
  const boxOf = ({ name, x, y, width, height }: SceneNode) => ({ name, x, y, width, height })

  test('to a component makes it a set, which takes its properties', () => {
    const { editor, id, layer, property, instance, parent, result } = chip()
    const seen = () => ({
      parent: parent().type,
      own: layer('Chip').componentPropertyDefinitions.map((each) => each.id),
      children: editor.graph
        .getChildren(parent().id)
        .filter(({ type }) => type === 'COMPONENT')
        .map(boxOf)
    })
    const made = doAndUndo(editor, seen, () => editor.addVariant(id('Chip')))
    expect(made).toEqual({
      parent: 'COMPONENT_SET',
      own: [],
      children: [
        { name: 'Property 1=Default', ...at(20, 20, 80, 32) },
        { name: 'Property 1=Variant2', ...at(20, 72, 80, 32) }
      ]
    })
    expect(boxOf(parent())).toEqual({ name: 'Chip', ...at(20, 20, 120, 124) })
    expect(parent()).toMatchObject({
      layoutMode: 'NONE',
      componentPropertyDefinitions: [
        {
          name: 'Property 1',
          type: 'VARIANT',
          defaultValue: 'Default',
          variantOptions: ['Default', 'Variant2']
        },
        { id: property, name: 'Label', type: 'TEXT' }
      ]
    })
    expect(instance.componentId).toBe(id('Chip'))
    expect(result().name).toBe('Property 1=Variant2')
    editor.undoAction()
    expect(editor.undo.canUndo).toBe(false)
  })

  test('to a set puts it below the last one, in a set that grows', () => {
    const { editor, id, parent } = chip()
    editor.addVariant(id('Chip'))
    const seen = () => ({
      options: parent().componentPropertyDefinitions[0].variantOptions,
      height: parent().height,
      last: editor.graph.getChildren(parent().id).map(boxOf).at(-1)
    })
    expect(doAndUndo(editor, seen, () => editor.addVariant(parent().id))).toEqual({
      options: ['Default', 'Variant2', 'Variant3'],
      height: 176,
      last: { name: 'Property 1=Variant3', ...at(20, 124, 80, 32) }
    })
  })

  test('never takes a value in use, even one a file left out of the set', () => {
    const { editor, setId, seen } = setOf({ State: ['Default'] }, [['Default'], ['Variant2']])
    editor.addVariant(setId)
    expect(seen().variants.at(-1)).toBe('State=Variant3')
    expect(editor.getComponentSetVariantConflicts(setId)).toEqual([])
  })

  test('to a set with auto layout lets the layout place it, over what a file had saved', async () => {
    const { editor, setId, layer, seen } = setOf(
      { State: ['Info', 'Warning'] },
      [['Info'], ['Warning']],
      {
        layoutMode: 'HORIZONTAL',
        primaryAxisSizing: 'HUG',
        counterAxisSizing: 'HUG',
        itemSpacing: 16,
        paddingTop: 16,
        paddingRight: 16,
        paddingBottom: 16,
        paddingLeft: 16
      },
      at(0, 0, 71, 25)
    )
    await Promise.resolve()
    editor.runLayoutForNode(setId)
    for (const node of [layer('Set'), ...editor.graph.getChildren(setId)]) {
      const { x, y, width, height } = node
      editor.graph.updateNode(node.id, { derivedLayout: { x, y, width, height } })
    }
    const { width } = layer('Set')
    const saved = structuredClone(layer('Set').derivedLayout)

    const added = expectDefined(editor.addVariant(setId))
    expect(editor.graph.getNode(added)).toMatchObject({ x: 16 + 2 * (71 + 16), y: 16 })
    expect(seen().variants).toEqual(['State=Info', 'State=Warning', 'State=Variant2'])
    expect(layer('Set').width).toBe(width + 71 + 16)
    editor.undoAction()
    expect(layer('Set')).toMatchObject({ width, derivedLayout: saved })
    expect(seen().variants).toHaveLength(2)
  })
})

describe('the values a set offers', () => {
  const two = () => setOf({ State: ['Default', 'Hover'] }, [['Default'], ['Hover']])
  const property = 'variant:State'

  test('can have one no variant uses yet, once, which goes without a word', () => {
    const { editor, setId } = two()
    const add = () => editor.addVariantValue(setId, property, 'Pressed')
    const options = () => editor.getVariantOptions(setId, property)
    expect([add(), add()]).toEqual([true, false])
    expect(options()).toEqual(['Default', 'Hover', 'Pressed'])
    expect(editor.getComponentSetPropertyDefs(setId)).toMatchObject([
      { id: property, variantOptions: ['Default', 'Hover', 'Pressed'] }
    ])
    expect(editor.getComponentSetPropertyDefs('no set')).toEqual([])
    expect(editor.removeVariantValue(setId, property, 'Pressed')).toEqual({ kind: 'changed' })
    expect(options()).toEqual(['Default', 'Hover'])
  })

  test('lose one in use only for another that keeps the variants apart', () => {
    const { editor, setId, seen } = two()
    const remove = (...replacement: string[]) =>
      editor.removeVariantValue(setId, property, 'Hover', ...replacement).kind
    expect([remove(), remove('Default')]).toEqual(['invalid', 'conflict'])
    editor.addVariantValue(setId, property, 'Pressed')
    const { variants } = doAndUndo(editor, seen, () => expect(remove('Pressed')).toBe('changed'))
    expect(variants).toEqual(['State=Default', 'State=Pressed'])
  })
})
