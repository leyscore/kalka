import { describe, expect, test } from 'bun:test'

import { linkImportedInstanceChildren } from '@kalka/fig/node-change'
import { recordInstanceOverride, type SceneNode } from '@kalka/scene-graph'

import { component, frame, type Sketch, stage, type Stage, text } from './helpers/stage'

/** An instance as a file gives it: with layers that do not say what they are copies of. */
function imported(s: Stage, of: string, ...layers: Sketch[]): SceneNode {
  const { id, width, height } = s.layer(of)
  const name = `Imported ${of}`
  s.draw(s.page, { type: 'INSTANCE', name, fields: { componentId: id, width, height }, layers })
  return s.layer(name)
}

const childrenOf = (s: Stage, { id }: SceneNode) => s.graph.getChildren(id)

describe('syncing an imported instance with its component', () => {
  test('changes the layers it has, at any depth, rather than add them again', () => {
    const s = stage(component('Sidebar', {}, frame('Footer', {}, frame('Row', { height: 24 }))))
    const instance = imported(s, 'Sidebar', frame('Footer', {}, frame('Row', { height: 24 })))
    const [footer] = childrenOf(s, instance)
    const [row] = childrenOf(s, footer)

    s.graph.updateNode(s.id('Footer'), { width: 60 })
    s.graph.updateNode(s.id('Row'), { height: 28, opacity: 0.8 })
    s.graph.syncInstances(s.id('Sidebar'))
    expect(instance.childIds).toEqual([footer.id])
    expect(footer).toMatchObject({ width: 60, childIds: [row.id] })
    expect(row).toMatchObject({ height: 28, opacity: 0.8 })
  })

  test('leaves what was changed in it, and only that', () => {
    const s = stage(component('Button', {}, text('Label', { text: 'Submit', fontSize: 14 })))
    const instance = imported(s, 'Button', text('Label', { text: 'Custom', fontSize: 14 }))
    const [label] = childrenOf(s, instance)
    recordInstanceOverride(s.graph, label.id, ['text'])

    s.graph.updateNode(s.id('Label'), { text: 'Click', fontSize: 16 })
    s.graph.syncInstances(s.id('Button'))
    expect(instance.childIds).toEqual([label.id])
    expect(label).toMatchObject({ text: 'Custom', fontSize: 16 })
  })

  test('adds what is new in the component after what was there, and leaves other layers last', () => {
    const s = stage(component('Menu', {}, frame('Item 1')))
    const instance = imported(s, 'Menu', frame('Item 1'), frame('Badge', { width: 20, height: 20 }))
    const [first, badge] = childrenOf(s, instance)
    s.draw(s.id('Menu'), frame('Item 2', { height: 32 }))
    const [, added] = childrenOf(s, s.layer('Menu'))

    s.graph.syncInstances(s.id('Menu'))
    expect(childrenOf(s, instance)).toMatchObject([
      { id: first.id },
      { name: 'Item 2', height: 32, componentId: added.id },
      { id: badge.id, name: 'Badge', width: 20, height: 20 }
    ])
  })

  test('takes layers of the same name in their order', () => {
    const s = stage(
      component('List', {}, text('Row', { width: 100, text: 'A' }), text('Row', { width: 200 }))
    )
    const instance = imported(s, 'List', text('Row', { text: 'Own A' }), text('Row', { text: 'B' }))
    const rows = childrenOf(s, instance)
    recordInstanceOverride(s.graph, rows[0].id, ['text'])
    for (const { id } of childrenOf(s, s.layer('List'))) s.graph.updateNode(id, { text: 'Changed' })

    s.graph.syncInstances(s.id('List'))
    expect(childrenOf(s, instance).map(({ id }) => id)).toEqual(rows.map(({ id }) => id))
    expect(rows).toMatchObject([
      { width: 100, text: 'Own A' },
      { width: 200, text: 'Changed' }
    ])
  })

  test('takes none of two layers if it cannot tell which one was renamed', () => {
    const s = stage(component('List', {}, frame('Row', { width: 100 })))
    const instance = imported(
      s,
      'List',
      frame('Row', { width: 20 }),
      frame('Row v2', { width: 100 })
    )
    const [extra, renamed] = childrenOf(s, instance)

    s.graph.syncInstances(s.id('List'))
    expect(extra).toMatchObject({ width: 20, componentId: null })
    expect(renamed).toMatchObject({ name: 'Row v2', componentId: null })
    const copies = childrenOf(s, instance).filter((each) => each.componentId === s.id('Row'))
    expect(copies).toHaveLength(1)
    expect(copies[0].id).not.toBe(extra.id)
  })
})

describe('syncing ends', () => {
  test('when a component has an instance of itself, right inside or deeper', () => {
    const s = stage(component('Self'), component('Outer', {}, component('Inner')))
    const nest = (parent: string, of: string) =>
      s.graph.createNode('INSTANCE', s.id(parent), { name: 'Nested', componentId: s.id(of) })
    nest('Self', 'Self')
    nest('Inner', 'Outer')

    for (const name of ['Self', 'Outer', 'Inner']) s.graph.syncInstances(s.id(name))
    expect(s.graph.countDescendants(s.id('Self'))).toBeLessThan(50)
    expect(s.graph.countDescendants(s.id('Outer'))).toBeLessThan(100)
  })

  test('when a listener syncs again, which another document can do meanwhile', () => {
    /** Documents whose component has the same id. */
    const documentWith = (width: number, ...layers: Sketch[]) => {
      const s = stage()
      s.graph.createNodeWithId('shared', 'COMPONENT', s.page, { name: 'Card', width })
      s.draw('shared', ...layers)
      return { graph: s.graph, instance: imported(s, 'Card') }
    }
    const [one, other] = [documentWith(100, frame('Row')), documentWith(80)]
    other.graph.updateNode(other.instance.id, { width: 10 })

    const widths: number[] = []
    const stop = one.graph.onNodeEvents({
      created: () => {
        one.graph.syncInstances('shared')
        other.graph.syncInstances('shared')
        widths.push(other.instance.width)
      }
    })
    one.graph.syncInstances('shared')
    stop()

    expect(widths).toEqual([80])
    expect(one.instance.width).toBe(100)
    expect(one.instance.childIds).toHaveLength(1)
  })
})

test('layers in a nested instance are linked to its own component, and follow that', () => {
  const s = stage(
    component('Icon', {}, frame('Glyph', { height: 30 })),
    component('Button', {}, frame('Content'))
  )
  const icon = { componentId: s.id('Icon') }
  const nested: Sketch = { type: 'INSTANCE', name: 'Icon', fields: icon, layers: [frame('Glyph')] }
  s.draw(s.id('Content'), nested)
  const instance = imported(s, 'Button', frame('Content', {}, nested))
  linkImportedInstanceChildren(s.graph)

  const glyph = s.within(instance, 'Content', 'Icon', 'Glyph')
  expect(glyph.componentId).toBe(s.id('Glyph'))
  s.graph.updateNode(s.id('Glyph'), { height: 40 })
  s.graph.syncInstances(s.id('Icon'))
  expect(glyph.height).toBe(40)
})
