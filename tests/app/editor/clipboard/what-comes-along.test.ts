import { describe, expect, test } from 'bun:test'

import { stylesPageId, type SceneNode } from '@kalka/scene-graph'

import { createEditorStore } from '@/app/editor/session/create'

import { expectDefined } from '#tests/helpers/assert'

type Store = ReturnType<typeof createEditorStore>
type Kind = SceneNode['type']

const nodeOf = ({ graph }: Store, id: string | null | undefined) =>
  expectDefined(graph.getNode(id ?? ''), `layer ${id}`)

/** Adds a layer to the page, or inside another. */
function add(store: Store, type: Kind, layer: Partial<SceneNode> = {}, parent?: SceneNode) {
  return store.graph.createNode(type, parent?.id ?? store.state.currentPageId, layer)
}

const instanceOf = (store: Store, { id }: SceneNode) =>
  expectDefined(store.graph.createInstance(id, store.state.currentPageId), 'the instance')

/** Everything in a document that a paste may add, by ID and what it refers to. */
function contentsOf({ graph }: Store) {
  const layers = [...graph.getAllNodes()].map(
    ({ id, childIds, componentId, boundVariables, fillStyleId, textStyleId }) => [
      id,
      { childIds: [...childIds], componentId, boundVariables, fillStyleId, textStyleId }
    ]
  )
  return structuredClone({
    layers: Object.fromEntries(layers),
    variables: [...graph.variables.keys()],
    collections: [...graph.variableCollections.keys()]
  })
}

/**
 * Copies layers and pastes them, here or in another document. Whatever came along must go when
 * the paste is undone, and come back when it is redone.
 */
async function pasteCopyOf(
  source: Store,
  layers: SceneNode[],
  { into: target = source, meanwhile }: { into?: Store; meanwhile?: () => void } = {}
) {
  source.select(layers.map(({ id }) => id))
  const { snapshot } = await source.prepareCopy()
  meanwhile?.()
  const before = contentsOf(target)
  await target.pasteSnapshot(expectDefined(snapshot, 'the copied layers'))
  const after = contentsOf(target)
  const pasted = [...target.state.selectedIds].map((id) => nodeOf(target, id))
  expect(pasted).toHaveLength(layers.length)
  target.undo.undo()
  expect(contentsOf(target)).toEqual(before)
  target.undo.redo()
  expect(contentsOf(target)).toEqual(after)
  return pasted.map(({ id }) => nodeOf(target, id))
}

describe('a component', () => {
  /** A button component with a label in it, and an instance of it, as the app makes one. */
  function button(prepare?: (store: Store, layers: SceneNode[]) => void) {
    const store = createEditorStore()
    const component = add(store, 'COMPONENT', { name: 'Button' })
    const label = add(store, 'RECTANGLE', { name: 'Label' }, component)
    prepare?.(store, [component, label])
    return { store, component, label, instance: instanceOf(store, component) }
  }

  test('stays the one an instance pasted beside it is of', async () => {
    const { store, component, instance } = button()
    const [copy] = await pasteCopyOf(store, [instance])
    expect(copy.componentId).toBe(component.id)
  })

  test('comes back when it was deleted after the copy', async () => {
    const { store, component, instance } = button()
    const meanwhile = () => store.graph.deleteNode(component.id)
    const [copy] = await pasteCopyOf(store, [instance], { meanwhile })
    expect(copy.componentId).not.toBe(component.id)
    expect(nodeOf(store, copy.componentId)).toMatchObject({ type: 'COMPONENT', name: 'Button' })
  })

  test('follows its instance to another document', async () => {
    const { store, instance } = button()
    const into = createEditorStore()
    const [copy] = await pasteCopyOf(store, [instance], { into })
    const component = nodeOf(into, copy.componentId)
    expect(component).toMatchObject({ type: 'COMPONENT', name: 'Button' })
    expect(nodeOf(into, copy.childIds[0]).componentId).toBe(component.childIds[0])
  })

  test('copied with its instance has that copy as its own', async () => {
    const { store, component, label, instance } = button()
    const [sent] = instance.childIds
    instance.instanceOverrides.descendants.set(label.id, new Map([['name', 'Go']]))
    const pasted = await pasteCopyOf(store, [component, instance])
    const other = expectDefined(pasted.find(({ type }) => type === 'COMPONENT'))
    const copy = expectDefined(pasted.find(({ type }) => type === 'INSTANCE'))
    const [otherLabel] = other.childIds
    expect(copy.componentId).toBe(other.id)
    expect(copy.childIds).not.toContain(sent)
    expect(nodeOf(store, copy.childIds[0]).componentId).toBe(otherLabel)
    // What the instance changes is said of the new component's layers.
    expect([...copy.instanceOverrides.descendants.keys()]).toEqual([otherLabel])
  })

  test('brings the variables its layers use', async () => {
    const source = button(({ graph }, layers) => {
      const sizes = graph.createCollection('Sizes').id
      const radius = graph.createVariable('Radius', 'FLOAT', sizes, 12).id
      for (const { id } of layers)
        graph.updateNode(id, { boundVariables: { cornerRadius: radius } })
    })
    const bound = { ...source.component.boundVariables }
    const into = createEditorStore()
    const [copy] = await pasteCopyOf(source.store, [source.instance], { into })

    const component = nodeOf(into, copy.componentId)
    const { cornerRadius } = component.boundVariables
    expect(into.graph.variables.get(cornerRadius)?.name).toBe('Radius')
    expect(nodeOf(into, component.childIds[0]).boundVariables).toEqual({ cornerRadius })
    expect(source.component.boundVariables).toEqual(bound)
  })
})

test('a variable brings the one it refers to, and the mode its layer shows', async () => {
  const source = createEditorStore()
  const { graph } = source
  const sizes = graph.createCollection('Sizes')
  graph.addMode(sizes.id, 'roomy', 'Roomy')
  graph.activeMode.set(sizes.id, 'roomy')
  const base = graph.createVariable('Base', 'FLOAT', sizes.id, 12)
  const radius = graph.createVariable('Radius', 'FLOAT', sizes.id, { aliasId: base.id })
  const card = add(source, 'RECTANGLE', {
    boundVariables: { cornerRadius: radius.id },
    variableModes: { [sizes.id]: 'roomy' }
  })
  const into = createEditorStore()
  const [copy] = await pasteCopyOf(source, [card], { into })

  const variables = [...into.graph.variables.values()]
  expect(variables.map(({ name }) => name).sort()).toEqual(['Base', 'Radius'])
  const [newBase, newRadius] = ['Base', 'Radius'].map((name) =>
    expectDefined(variables.find((variable) => variable.name === name))
  )
  expect(copy.boundVariables).toEqual({ cornerRadius: newRadius.id })
  for (const value of Object.values(newRadius.valuesByMode))
    expect(value).toEqual({ aliasId: newBase.id })

  // Collections and modes get IDs of their own, or they could be mistaken for the document's.
  const [collection] = into.graph.variableCollections.values()
  const modes = collection.modes.map(({ modeId }) => modeId)
  expect(collection.name).toBe('Sizes')
  expect(modes).not.toContain('roomy')
  expect(copy.variableModes).toEqual({
    [collection.id]: into.graph.getActiveModeId(collection.id)
  })
})

describe('a style', () => {
  /** A color style as a .fig file has it, which layers name by the ID it has there. */
  function withFileStyle() {
    const store = createEditorStore()
    const style = add(store, 'RECTANGLE', {
      name: 'Brand/Primary',
      sharedStyleType: 'FILL',
      internalOnly: true
    })
    const source = { ...style.source, format: 'fig', id: 'file:style' } as const
    store.graph.preserveSourceMetadataDuring(() => store.graph.updateNode(style.id, { source }))
    return store
  }

  /** A document with the hidden page for styles, which stays once a paste has made it. */
  function withStylesPage() {
    const store = createEditorStore()
    stylesPageId(store.graph)
    return store
  }

  function expectStyled(store: Store, { fillStyleId }: SceneNode) {
    expect(fillStyleId).not.toBe('file:style')
    const styles = [...store.graph.getAllNodes()].filter(({ source }) => source.id === fillStyleId)
    expect(styles).toMatchObject([{ name: 'Brand/Primary', sharedStyleType: 'FILL' }])
  }

  test('follows its layer to another document', async () => {
    const source = withFileStyle()
    const card = add(source, 'RECTANGLE', { fillStyleId: 'file:style' })
    const into = withStylesPage()
    const [copy] = await pasteCopyOf(source, [card], { into })
    expectStyled(into, copy)
  })

  test('follows the component of an instance too', async () => {
    const source = withFileStyle()
    const component = add(source, 'COMPONENT', { fillStyleId: 'file:style' })
    const instance = instanceOf(source, component)
    const into = withStylesPage()
    const [copy] = await pasteCopyOf(source, [instance], { into })
    expectStyled(into, nodeOf(into, copy.componentId))
  })

  test('is not doubled in its own document', async () => {
    const store = createEditorStore()
    const title = add(store, 'TEXT', { text: 'Title', fontSize: 48 })
    const style = expectDefined(store.createTextStyle('Heading/H1', [title.id]))
    const [copy] = await pasteCopyOf(store, [title])
    expect(copy.textStyleId).toBe(style.id)
    expect([...store.graph.getAllNodes()].filter((node) => node.sharedStyleType)).toHaveLength(1)
  })
})
