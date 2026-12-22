import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { at, box, component, frame, Stage, stage, text } from '../helpers/stage'

describe('making and changing layers', () => {
  test('a layer has the fields it is made with, and those it is given later', () => {
    const { graph, layer } = stage(box('Card', at(100, 80, 200, 150)))
    const card = layer('Card')
    expect(card).toMatchObject({ type: 'RECTANGLE', x: 100, y: 80, width: 200, height: 150 })

    graph.updateNode(card.id, { x: 200, name: 'Moved' })
    expect(layer('Moved')).toMatchObject({ id: card.id, x: 200, y: 80 })
  })

  test('a made id never takes the place of an imported one', () => {
    let made = 0
    const s = new Stage([], new SceneGraph(() => `0:${++made}`))
    const taken = `0:${made + 1}`
    s.draw(s.page, box('Imported', { id: taken }), box('Made'))

    expect(s.id('Imported')).toBe(taken)
    expect(s.id('Made')).not.toBe(taken)
    expect(s.inside(s.page)).toEqual(['Imported', 'Made'])
  })

  test('layers are listed in the order they were made, on their own page', () => {
    const { graph, page, inside } = stage(box('A'), box('B'), box('C'))
    expect(graph.getPages().map(({ name }) => name)).toEqual(['Page 1'])

    const second = graph.addPage('Page 2')
    expect(graph.getPages().map(({ name }) => name)).toEqual(['Page 1', 'Page 2'])
    expect(inside(page)).toEqual(['A', 'B', 'C'])
    expect(inside(second.id)).toEqual([])
  })
})

describe('deleting layers', () => {
  test('takes all that is inside, at any depth, and nothing beside', () => {
    const { graph, page, id, inside } = stage(
      frame('Outer', {}, frame('Inner', {}, box('Leaf')), box('Beside the inner one')),
      box('Survivor')
    )
    const gone = ['Outer', 'Inner', 'Leaf', 'Beside the inner one'].map(id)
    graph.deleteNode(gone[0])

    expect(gone.filter((each) => graph.getNode(each))).toEqual([])
    expect(inside(page)).toEqual(['Survivor'])
  })

  test('leaves the document itself', () => {
    const { graph } = stage(box('Layer'))
    graph.deleteNode(graph.rootId)
    expect(graph.nodeCount).toBe(3)
  })

  test('forgets an instance', () => {
    const s = stage(component('Button', {}, box('Fill')))
    const instance = s.instance('Button')
    expect(s.graph.getInstances(s.id('Button'))).toEqual([instance])
    s.graph.deleteNode(instance.id)
    expect(s.graph.getInstances(s.id('Button'))).toEqual([])
  })
})

describe('moving a layer to another parent', () => {
  test('it stays where it is on the page, and so do the layers in it', () => {
    const { graph, page, id, inside, layer } = stage(
      frame('First', at(200, 100, 400)),
      frame('Second', at(50, 50, 400)),
      frame('Moved', at(300, 150, 80), box('In it', at(10, 10, 20)))
    )
    for (const [parent, x, y] of [
      ['First', 100, 50],
      ['Second', 250, 100]
    ] as const) {
      graph.reparentNode(id('Moved'), id(parent))
      expect(inside(id(parent))).toEqual(['Moved'])
      expect(layer('Moved')).toMatchObject({ x, y, parentId: id(parent) })
      expect(graph.getAbsolutePosition(id('Moved'))).toEqual({ x: 300, y: 150 })
      expect(graph.getAbsolutePosition(id('In it'))).toEqual({ x: 310, y: 160 })
    }
    expect(inside(id('First'))).toEqual([])
    expect(inside(page)).toEqual(['First', 'Second'])
  })

  test('to the one it has changes nothing', () => {
    const { graph, page, inside, layer } = stage(box('Still', at(100, 200)), box('Other'))
    graph.reparentNode(layer('Still').id, page)
    expect(layer('Still')).toMatchObject({ x: 100, y: 200, parentId: page })
    expect(inside(page)).toHaveLength(2)
  })

  test('looking up through parents that go round in a circle ends', () => {
    const { graph, page, id, layer } = stage(frame('First', {}, frame('Second')))
    graph.updateNode(id('First'), { parentId: id('Second') })

    const second = graph.getChildren(id('First'))[0]
    expect(graph.isDescendant(second.id, page)).toBe(false)
    expect(graph.closest(second.id, ({ type }) => type === 'CANVAS')).toBeUndefined()
    expect(graph.closest(second.id, ({ name }) => name === 'First')).toBe(layer('First'))
  })
})

describe('instances', () => {
  const card = () =>
    stage(component('Card', at(0, 0, 200, 100), text('Title', { text: 'Hello', fontSize: 14 })))

  test('are made with copies of the layers, each linked to its original', () => {
    const s = card()
    const instance = s.instance('Card')
    expect(instance).toMatchObject({ type: 'INSTANCE', componentId: s.id('Card'), width: 200 })
    expect(s.graph.getChildren(instance.id)).toMatchObject([
      { name: 'Title', text: 'Hello', componentId: s.id('Title') }
    ])
  })

  test('follow their component, but for what they changed', () => {
    const s = card()
    const [plain, changed] = [s.instance('Card'), s.instance('Card')].map(
      ({ id }) => s.graph.getChildren(id)[0]
    )
    s.graph.updateNode(changed.id, { text: 'Custom' })
    s.graph.updateNode(changed.parentId ?? '', {
      instanceOverrides: {
        self: new Map(),
        descendants: new Map([[changed.id, new Map([['text', 'Custom']])]])
      }
    })

    s.graph.updateNode(s.id('Title'), { text: 'Bye', fontSize: 20 })
    s.graph.syncInstances(s.id('Card'))
    expect(plain).toMatchObject({ text: 'Bye', fontSize: 20 })
    expect(changed).toMatchObject({ text: 'Custom', fontSize: 20 })
  })

  test('get the layers added to their component', () => {
    const s = card()
    const instance = s.instance('Card')
    s.draw(s.id('Card'), text('Label', { text: 'New' }))
    s.graph.syncInstances(s.id('Card'))

    expect(s.inside(instance.id)).toEqual(['Title', 'Label'])
    expect(s.graph.getChildren(instance.id)[1].text).toBe('New')
  })

  test('become frames of their own when detached', () => {
    const s = card()
    const instance = s.instance('Card')
    s.graph.detachInstance(instance.id)
    expect(instance).toMatchObject({ type: 'FRAME', componentId: null })
    expect(s.graph.getInstances(s.id('Card'))).toEqual([])
  })
})

describe('listing all that is in a layer', () => {
  test('goes down before it goes on, and counts depth from the one asked for', () => {
    const { graph, page, id } = stage(
      frame('First', {}, frame('Nested', {}, box('Leaf'))),
      box('Sibling')
    )
    const listed = (...args: Parameters<SceneGraph['flattenTree']>) =>
      graph.flattenTree(...args).map(({ node, depth }) => `${depth} ${node.name}`)

    expect(listed(page, 3)).toEqual(['3 First', '4 Nested', '5 Leaf', '3 Sibling'])
    expect(listed()).toEqual(['0 Page 1', '1 First', '2 Nested', '3 Leaf', '1 Sibling'])
    expect(listed(id('Leaf'))).toEqual([])
    expect(listed('missing')).toEqual([])
  })

  test('takes a frame with a million layers', () => {
    const { graph, page, id, layer } = stage(frame('Wide', {}, box('Leaf')), box('Sibling'))
    const many = 1_000_000
    const leaf = id('Leaf')
    // The same layer over and over, since making as many would be what takes the time.
    graph.setNodeFieldsRaw(id('Wide'), { childIds: Array.from({ length: many }, () => leaf) })

    const listed = graph.flattenTree(page)
    expect(listed).toHaveLength(many + 2)
    expect([listed[0], listed[many], listed[many + 1]]).toEqual([
      { node: graph.getChildren(page)[0], depth: 0 },
      { node: layer('Leaf'), depth: 1 },
      { node: layer('Sibling'), depth: 0 }
    ])
  })

  test('takes frames nested 30,000 deep', () => {
    const { graph, page } = stage()
    const deepest = 30_000
    let innermost = graph.createNode('FRAME', page)
    for (let depth = 1; depth <= deepest; depth++)
      innermost = graph.createNode('FRAME', innermost.id)
    expect(graph.flattenTree(page).at(-1)).toEqual({ node: innermost, depth: deepest })
  })

  test('lists each layer once in a damaged tree that repeats or contains itself', () => {
    const { graph, page, id } = stage(frame('Outer', {}, frame('Inner', {}, box('Leaf'))))
    const [outer, inner, leaf] = ['Outer', 'Inner', 'Leaf'].map(id)
    graph.setNodeFieldsRaw(inner, { childIds: [leaf, outer, inner, inner] })
    expect(graph.flattenTree(page).map(({ node }) => node.id)).toEqual([outer, inner, leaf])

    // Were each link followed, 40 frames that hold the next one twice would list 2^40 layers.
    const doubled = stage()
    let last = doubled.graph.createNode('FRAME', doubled.page)
    for (let count = 0; count < 40; count++) {
      const next = doubled.graph.createNode('FRAME', last.id)
      doubled.graph.setNodeFieldsRaw(last.id, { childIds: [next.id, next.id] })
      last = next
    }
    doubled.draw(last.id, box('Leaf'))
    expect(doubled.graph.flattenTree(doubled.page)).toHaveLength(42)
  })
})
