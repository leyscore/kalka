import { describe, expect, test } from 'bun:test'

import { createDefaultNode } from '#scene-graph/node-defaults'
import { writingNodes } from '#scene-graph/node-lock'
import { PackedNodeMap } from '#scene-graph/packed/map'

import type { SceneNode } from '@kalka/scene-graph'

function packedMap(...nodes: SceneNode[]): PackedNodeMap {
  const map = PackedNodeMap.create()
  if (!map) throw new Error('The engine is not available')
  for (const node of nodes) map.set(node.id, node)
  return map
}

function settleAll(map: PackedNodeMap): void {
  for (let round = 0; round < 4; round++) while (map.settle(1));
}

/** Lets go of every object the map only refers to weakly. */
async function collect(): Promise<void> {
  // Whatever this turn read stays alive until it ends.
  await Bun.sleep(1)
  Bun.gc(true)
}

const layer = (id: string, overrides: Partial<SceneNode> = {}) =>
  createDefaultNode(() => id, 'FRAME', overrides)

describe('PackedNodeMap', () => {
  test('a packed layer reads as it was', async () => {
    const outline = new Uint8Array([1, 2, 3])
    const make = () => {
      const node = createDefaultNode(() => 'a', 'TEXT', {
        name: '\uFEFFTitle',
        parentId: 'root',
        childIds: ['b', 'c'],
        x: -0,
        y: 1.5,
        opacity: 0.4,
        fills: [],
        text: 'héllo 🎨',
        booleanOperation: undefined,
        fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: outline }],
        instanceOverrides: {
          self: new Map<string, unknown>([
            ['text', 'x'],
            ['name', undefined]
          ]),
          descendants: new Map([['d', new Map<string, unknown>([['visible', false]])]])
        }
      })
      node.source.fig.rawNodeFields = { big: 12n, nested: [{ deep: null }] }
      Reflect.deleteProperty(node, 'videoPlayback')
      return node
    }
    const map = packedMap(make())
    settleAll(map)
    expect(map.packedCount).toBe(1)
    await collect()
    const read = map.get('a')
    expect(read).toStrictEqual(make())
    expect(Object.is(read?.x, -0)).toBe(true)
    expect(read && 'videoPlayback' in read).toBe(false)
    expect(read && 'booleanOperation' in read).toBe(true)
  })

  test('a layer keeps its object while something holds it', async () => {
    const node = layer('a')
    const map = packedMap(node)
    settleAll(map)
    await collect()
    expect(map.get('a')).toBe(node)
  })

  test('a woken layer keeps what is written into it', async () => {
    const map = packedMap(layer('a'))
    settleAll(map)
    await collect()
    const write = () => {
      const node = map.get('a')
      if (!node) throw new Error('missing')
      map.wake('a')
      writingNodes(() => {
        node.name = 'Renamed'
        node.childIds = ['b']
      })
    }
    write()
    expect(map.packedCount).toBe(0)
    await collect()
    expect(map.get('a')?.name).toBe('Renamed')
    settleAll(map)
    await collect()
    expect(map.packedCount).toBe(1)
    expect(map.get('a')?.childIds).toEqual(['b'])
  })

  test('overrides changed in place without a word last', async () => {
    const map = packedMap(createDefaultNode(() => 'a', 'INSTANCE'))
    settleAll(map)
    map.get('a')?.instanceOverrides.self.set('text', 'Hi')
    await collect()
    expect(map.packedCount).toBe(1)
    expect(map.get('a')?.instanceOverrides.self.get('text')).toBe('Hi')
  })

  test('a layer just written is not packed in the same round', () => {
    const [a, b] = [layer('a'), layer('b')]
    const map = packedMap(a, b)
    map.settle(10)
    map.wake('b')
    map.settle(10)
    expect(map.packedCount).toBe(1)
    settleAll(map)
    expect(map.packedCount).toBe(2)
  })

  test('order, replacing and deleting are those of a map', () => {
    const map = packedMap(layer('a'), layer('b'), layer('c'))
    settleAll(map)
    const other = layer('b', { name: 'Other' })
    map.set('b', other)
    expect([...map.keys()]).toEqual(['a', 'b', 'c'])
    expect(map.get('b')).toBe(other)
    expect(map.delete('a')).toBe(true)
    expect(map.delete('a')).toBe(false)
    expect([...map].map(([id, node]) => `${id}:${node.name}`)).toEqual(['b:Other', 'c:Frame'])
    expect(new Map(map).size).toBe(2)
    expect(map.packedCount).toBe(1)
    map.clear()
    expect([map.size, map.packedCount]).toEqual([0, 0])
  })

  test('a layer the store cannot give back as it was stays an object', async () => {
    const map = packedMap(
      layer('a', { pluginData: [new Map()] as never }),
      layer('b', { name: '\uD800' })
    )
    settleAll(map)
    expect(map.packedCount).toBe(0)
    await collect()
    expect(map.get('a')?.pluginData).toEqual([new Map()] as never)
    expect(map.get('b')?.name).toBe('\uD800')
  })

  test('a lent copy stays as it was while the map goes on changing', async () => {
    const map = packedMap(layer('a', { name: 'A' }), layer('b'), layer('c', { childIds: ['d'] }))
    settleAll(map)
    await collect()
    expect(map.packedCount).toBe(3)
    await map.lendCopy(async (copy) => {
      const held = map.get('a')
      map.wake('a')
      writingNodes(() => held && Object.assign(held, { name: 'Renamed' }))
      map.delete('b')
      map.set('d', layer('d'))
      settleAll(map)
      await collect()
      expect([...copy.keys()]).toEqual(['a', 'b', 'c'])
      expect(copy.get('a')?.name).toBe('A')
      expect(copy.get('b')).toEqual(layer('b'))

      copy.delete('c')
      copy.set('a', layer('a', { name: 'Copied' }))
      expect(map.get('a')?.name).toBe('Renamed')
      expect(map.get('c')?.childIds).toEqual(['d'])
    })
    expect([...map.keys()]).toEqual(['a', 'c', 'd'])
    settleAll(map)
    // The slots the map let go of meanwhile are free again.
    expect(map.packedCount).toBe(3)
  })

  test('a lent copy has objects of its own for the layers that are not packed', async () => {
    const map = packedMap(layer('a', { childIds: ['b'] }))
    await map.lendCopy(async (copy) => {
      expect(copy.get('a')).toEqual(layer('a', { childIds: ['b'] }))
      expect(copy.get('a')).not.toBe(map.get('a'))
      expect(copy.get('a')?.childIds).not.toBe(map.get('a')?.childIds)
    })
  })

  test('says which record each layer was read from, packed or not', async () => {
    const read = layer('a')
    read.source.id = '4:2'
    const map = packedMap(read, layer('b'))
    const ids: Array<[string, string | null]> = [
      ['a', '4:2'],
      ['b', null]
    ]
    expect(map.sourceIds()).toEqual(ids)
    settleAll(map)
    await collect()
    expect(map.sourceIds()).toEqual(ids)
    expect(map.sourceIds()).toEqual(ids)
    const held = map.get('b')
    map.wake('b')
    writingNodes(() => held && Object.assign(held, { source: { ...held.source, id: '5:1' } }))
    settleAll(map)
    expect(map.sourceIds()).toEqual([
      ['a', '4:2'],
      ['b', '5:1']
    ])
  })

  test('finds a layer that has to stay an object', () => {
    const picture = { data: new Uint8Array([1]), width: 1, height: 1 }
    const text = layer('a', { visible: false })
    Object.assign(text, { textPicture: picture })
    const map = packedMap(text, layer('b'))
    settleAll(map)
    expect(map.packedCount).toBe(1)
    expect(map.setting(['visible']).map(({ id }) => id)).toEqual(['a'])
  })
})
