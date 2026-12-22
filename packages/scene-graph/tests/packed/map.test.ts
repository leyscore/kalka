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
})
