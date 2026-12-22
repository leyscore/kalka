import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { component, doAndUndo, frame, stage, words } from '#core-tests/helpers/stage'

import type { ComponentPropertyDefinition } from '@kalka/scene-graph'

import type { ExposableComponentField } from '#core/editor/components/authoring/fields'

/** A button with a label, a hint, a badge and an icon, two instances of it, and more icons. */
async function button() {
  const drawn = stage([
    component('Star', {}, words('Star name', { text: '★' })),
    component('Moon'),
    component(
      'Button',
      {},
      words('Label', { text: 'Send' }),
      words('Hint', { text: 'now' }),
      frame('Badge')
    )
  ])
  const { editor, id, layer, place } = drawn
  const { graph } = editor
  place('Star', 'Icon', 'Button')
  place('Button', 'First')
  place('Button', 'Second')
  // Instances follow their component a moment after it is edited.
  const settled = () => Promise.resolve()
  await settled()
  editor.undo.clear()

  const expose = (name: string, field: ExposableComponentField, called = name) =>
    editor.exposeComponentProperty(id(name), field, called)
  const part = (of: string, name: string) =>
    expectDefined(
      graph.getChildren(id(of)).find((each) => each.name === name),
      `${name} in ${of}`
    )
  return {
    ...drawn,
    graph,
    settled,
    part,
    expose,
    /** Exposes a field that can be. */
    property: (...args: Parameters<typeof expose>) => expectDefined(expose(...args), 'property'),
    set: (instance: string, propertyId: string, value: string) =>
      editor.setInstanceComponentProperty(id(instance), propertyId, value),
    given: (instance: string) => ({ ...layer(instance).componentPropertyAssignments }),
    links: (name: string) => layer(name).componentPropertyReferences,
    defined: (on = 'Button') =>
      layer(on).componentPropertyDefinitions.map(({ name, defaultValue }) => [name, defaultValue]),
    /** The label and the hint of each. */
    said: (...of: string[]) => of.map((each) => [part(each, 'Label').text, part(each, 'Hint').text])
  }
}

describe('exposing a field of a layer', () => {
  type PropertyType = ComponentPropertyDefinition['type']
  const fields: [ExposableComponentField, of: string, PropertyType, shown: string][] = [
    ['TEXT', 'Label', 'TEXT', 'Send'],
    ['VISIBLE', 'Badge', 'BOOLEAN', 'true'],
    ['INSTANCE_SWAP', 'Icon', 'INSTANCE_SWAP', 'Star']
  ]
  test.each(fields)(
    '%s of %s makes a property of it, in one step',
    async (field, of, type, now) => {
      const { editor, id, layer, links, property } = await button()
      let made = ''
      const look = () => [layer('Button').componentPropertyDefinitions, links(of)]
      doAndUndo(editor, look, () => {
        made = property(of, field)
      })
      const defaultValue = now === 'Star' ? id('Star') : now
      expect(look()).toEqual([
        [{ id: made, name: of, type, defaultValue }],
        [{ propertyId: made, field }]
      ])
      editor.undoAction()
      expect(editor.undo.canUndo).toBe(false)
    }
  )

  test('lets each instance have its own, and not the component', async () => {
    const { editor, id, part, property, set, layer } = await button()
    // Found by its type, as it takes the name of what it shows.
    const iconOf = (instance: string) =>
      expectDefined(
        editor.graph.getChildren(id(instance)).find(({ type }) => type === 'INSTANCE'),
        'the icon'
      )
    const [label, badge, icon] = [
      property('Label', 'TEXT'),
      property('Badge', 'VISIBLE'),
      property('Icon', 'INSTANCE_SWAP')
    ]
    const steps: [string, string, seen: () => unknown, now: unknown][] = [
      [label, 'Buy', () => part('First', 'Label').text, 'Buy'],
      [badge, 'false', () => part('First', 'Badge').visible, false],
      [icon, id('Moon'), () => iconOf('First').childIds.length, 0]
    ]
    for (const [name, value, seen, now] of steps)
      expect(doAndUndo(editor, seen, () => set('First', name, value))).toBe(now)
    expect([layer('Label').text, layer('Badge').visible]).toEqual(['Send', true])
  })

  test('needs a name no other property has, and changes nothing otherwise', async () => {
    const { editor, id, expose, property } = await button()
    const label = property('Label', 'TEXT')
    editor.undo.clear()
    expect(['', '  ', 'Label', ' Label '].map((name) => expose('Badge', 'VISIBLE', name))).toEqual(
      Array.from({ length: 4 }, () => null)
    )
    expect(editor.renameComponentProperty(id('Button'), label, ' ')).toBe(false)
    expect(editor.bindComponentProperty(id('Badge'), 'TEXT', label)).toBe(false)
    expect(editor.bindComponentProperty(id('Badge'), 'VISIBLE', label)).toBe(false)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('is for the layers a component draws itself', async () => {
    const { editor, id, part, expose, graph } = await button()
    const inIcon = graph.getChildren(id('Icon'))[0].id
    for (const inherited of [part('First', 'Label').id, inIcon]) {
      expect(editor.getComponentPropertyAuthoring(inherited)).toBeNull()
      expect(editor.exposeComponentProperty(inherited, 'TEXT', 'Not here')).toBeNull()
    }
    expect(expose('Button', 'VISIBLE')).toBeNull()
  })
})

describe('linking a second layer to a property', () => {
  test('makes one value drive both, on every instance', async () => {
    const { editor, id, property, set, said, settled } = await button()
    const label = property('Label', 'TEXT')
    editor.bindComponentProperty(id('Hint'), 'TEXT', label)
    await settled()
    expect(said('Button', 'First')).toEqual(Array.from({ length: 2 }, () => ['Send', 'Send']))
    const look = () => said('First', 'Second')
    expect(doAndUndo(editor, look, () => set('First', label, 'Buy'))).toEqual([
      ['Buy', 'Buy'],
      ['Send', 'Send']
    ])
  })

  test('gives it the value an instance already had, until that is undone', async () => {
    const { editor, id, property, set, said, settled, links, given } = await button()
    const label = property('Label', 'TEXT')
    set('First', label, 'Buy')
    editor.bindComponentProperty(id('Hint'), 'TEXT', label)
    await settled()
    expect(said('First')).toEqual([['Buy', 'Buy']])
    editor.undoAction()
    await settled()
    expect(said('First')).toEqual([['Buy', 'now']])
    expect([links('Hint'), given('First')]).toEqual([[], { [label]: 'Buy' }])
  })
})

describe('a property', () => {
  test('is renamed, and keeps its place, its links and its values', async () => {
    const { editor, id, property, set, defined, given, layer } = await button()
    const [label, badge] = [property('Label', 'TEXT'), property('Badge', 'VISIBLE')]
    set('First', badge, 'false')
    const look = () => defined().map(([name]) => name)
    const rename = () => editor.renameComponentProperty(id('Button'), badge, ' Has a badge ')
    expect(doAndUndo(editor, look, rename)).toEqual(['Label', 'Has a badge'])
    expect(rename()).toBe(true)
    expect(layer('Button').componentPropertyDefinitions.map((each) => each.id)).toEqual([
      label,
      badge
    ])
    expect(editor.getComponentPropertyBindings(id('Button'), badge)).toEqual([
      { nodeId: id('Badge'), name: 'Badge', field: 'VISIBLE' }
    ])
    expect(given('First')).toEqual({ [badge]: 'false' })
    expect(editor.getInstanceComponentPropertyDefinitions(id('First'))[1].name).toBe('Has a badge')
  })

  test('is deleted with its links and values, which undo gives back', async () => {
    const { editor, id, part, property, set, defined, links, given, settled } = await button()
    const badge = property('Badge', 'VISIBLE')
    set('First', badge, 'false')
    const look = () => [defined(), links('Badge'), given('First')]
    const gone = doAndUndo(editor, look, () => editor.deleteComponentProperty(id('Button'), badge))
    expect(gone).toEqual([[], [], {}])
    expect(editor.deleteComponentProperty(id('Button'), badge)).toBe(false)
    editor.undoAction()
    await settled()
    expect(part('First', 'Badge').visible).toBe(false)
    expect(editor.deleteComponentProperty(id('Button'), badge)).toBe(true)
  })

  test('has one default, for the layers it drives and the instances with no value', async () => {
    const { editor, id, property, set, said, defined, settled } = await button()
    const label = property('Label', 'TEXT')
    editor.bindComponentProperty(id('Hint'), 'TEXT', label)
    set('Second', label, 'Buy')
    await settled()
    expect(editor.setComponentPropertyDefault(id('Button'), label, 'Go')).toBe(true)
    await settled()
    expect(defined()).toEqual([['Label', 'Go']])
    expect(said('Button', 'First', 'Second')).toEqual([
      ['Go', 'Go'],
      ['Go', 'Go'],
      ['Buy', 'Buy']
    ])
    editor.undoAction()
    await settled()
    expect(defined()).toEqual([['Label', 'Send']])
    expect(said('Button', 'First')).toEqual(Array.from({ length: 2 }, () => ['Send', 'Send']))
  })

  test('moves among the others, to a place there is', async () => {
    const { editor, id, property, defined } = await button()
    const [, badge] = [property('Label', 'TEXT'), property('Badge', 'VISIBLE')]
    const look = () => defined().map(([name]) => name)
    const move = (to: number) => editor.moveComponentProperty(id('Button'), badge, to)
    expect(doAndUndo(editor, look, () => move(0))).toEqual(['Badge', 'Label'])
    expect([move(5), move(-1)]).toEqual([false, false])
    expect(look()).toEqual(['Badge', 'Label'])
    expect(move(1)).toBe(true)
  })

  test('of a library is only for instances to set', async () => {
    const { editor, id, property, set, said, graph } = await button()
    const label = property('Label', 'TEXT')
    graph.updateNode(id('Button'), {
      librarySource: {
        identity: { libraryId: 'kit', assetKey: 'button', revisionId: '1' },
        sourceNodeId: 'button',
        readOnly: true
      }
    })
    expect(editor.getComponentPropertyAuthoring(id('Label'))?.editable).toBe(false)
    const edits = [
      () => editor.exposeComponentProperty(id('Label'), 'VISIBLE', 'Shown'),
      () => editor.bindComponentProperty(id('Label'), 'TEXT', null),
      () => editor.renameComponentProperty(id('Button'), label, 'Words'),
      () => editor.deleteComponentProperty(id('Button'), label)
    ]
    for (const edit of edits) expect(edit).toThrow()
    set('First', label, 'Buy')
    expect(said('First')).toEqual([['Buy', 'now']])
  })
})

describe('the variants of a set', () => {
  /** The button in a set with a second variant that has a label of its own. */
  async function buttons() {
    const on = await button()
    const { graph, page, id } = on
    const family = graph.createNode('COMPONENT_SET', page, { name: 'Buttons' }).id
    const quiet = graph.createNode('COMPONENT', family, { name: 'Quiet' }).id
    const quietLabel = graph.createNode('TEXT', quiet, { name: 'Quiet label', text: 'Psst' }).id
    const combine = () => graph.reparentNode(id('Button'), family)
    return { ...on, family, quiet, quietLabel, combine }
  }

  test('share a property, whose value stays when the instance becomes another', async () => {
    const on = await buttons()
    const { editor, graph, family, quiet, quietLabel, layer, id, settled } = on
    on.combine()
    const label = on.property('Label', 'TEXT')
    expect(graph.getNode(family)?.componentPropertyDefinitions.map((each) => each.id)).toEqual([
      label
    ])
    expect(editor.bindComponentProperty(quietLabel, 'TEXT', label)).toBe(true)
    editor.addPropertyDefinition(family, 'Tone', 'VARIANT', 'Loud')
    const tone = graph.getNode(family)?.componentPropertyDefinitions.at(-1)?.id ?? ''
    editor.setVariantPropertyValue(quiet, tone, 'Quiet')
    on.set('First', label, 'Buy')
    on.set('First', tone, 'Quiet')
    await settled()
    expect(layer('First').componentId).toBe(quiet)
    expect(graph.getChildren(id('First')).map(({ text }) => text)).toEqual(['Buy'])
  })

  test('do not have a name twice, whether it is theirs or shared', async () => {
    const { editor, family, quietLabel, id, property, combine } = await buttons()
    const own = property('Label', 'TEXT', 'Own')
    combine()
    expect(editor.exposeComponentProperty(quietLabel, 'TEXT', 'Own')).toBeNull()
    const shared = editor.exposeComponentProperty(quietLabel, 'TEXT', 'Shared') ?? ''
    expect(editor.renameComponentProperty(family, shared, 'Own')).toBe(false)
    expect(editor.renameComponentProperty(id('Button'), own, 'Shared')).toBe(false)
    expect(editor.renameComponentProperty(family, shared, 'Everyone’s')).toBe(true)
  })
})

test('a nested instance is exposed once it has a property to show, but not in an instance', async () => {
  const { editor, id, layer, graph, property, settled } = await button()
  expect(editor.getExposableInstances(id('Button')).map((each) => each.id)).toEqual([id('Icon')])
  const expose = (nodeId = id('Icon')) => editor.setInstanceExposed(nodeId, true)
  expect(expose()).toBe(false)
  property('Star name', 'TEXT')
  expect(doAndUndo(editor, () => layer('Icon').isExposedInstance, expose)).toBe(true)
  await settled()
  const copy = graph.getChildren(id('First')).find(({ type }) => type === 'INSTANCE')
  expect(expose(copy?.id)).toBe(false)
})
