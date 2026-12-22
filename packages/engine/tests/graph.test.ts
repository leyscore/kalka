import { describe, expect, test } from 'bun:test'

import { GraphStore, type GraphValue, LayerBatchWriter } from '@kalka/engine'

function newStore(): GraphStore {
  const store = GraphStore.create()
  if (!store) throw new Error('The engine is not available')
  return store
}

describe('GraphStore', () => {
  test('keeps every kind of value as it was set', () => {
    const store = newStore()
    const slot = store.create('1:1')
    const values: Record<string, GraphValue> = {
      name: 'Café ☕ '.repeat(40),
      // Three bytes kept per character, one used: the text moves back after its length.
      ascii: 'a'.repeat(50),
      visible: false,
      locked: true,
      parentHint: null,
      missing: undefined,
      fontSize: 13.5,
      count: -7,
      negativeZero: -0,
      huge: 2 ** 40,
      bigint: 12345678901234567890n,
      bytes: new Uint8Array([0, 1, 255]),
      fills: [
        { type: 'SOLID', color: { r: 1, g: 0.5, b: 0, a: 1 }, opacity: 1, visible: true },
        { type: 'IMAGE', imageHash: 'abc', scaleMode: 'FILL' }
      ],
      empty: [],
      nested: { a: [[], {}, [1, [2, [3]]]] }
    }
    for (const [field, value] of Object.entries(values)) store.set(slot, field, value)
    for (const [field, value] of Object.entries(values))
      expect(store.get(slot, field)).toEqual(value)
    expect(Object.is(store.get(slot, 'negativeZero'), -0)).toBe(true)
    expect(store.ownFields(slot)).toEqual(values)
    store.dispose()
  })

  test('leaves fields at their default out of a layer', () => {
    const store = newStore()
    store.setDefault('name', 'Rectangle')
    store.setDefault('fills', [])
    store.setDefault('description', 'd'.repeat(50))
    const slot = store.create('1:1')
    expect(store.get(slot, 'name')).toBe('Rectangle')
    expect(store.get(slot, 'unset')).toBeUndefined()
    store.set(slot, 'name', 'Card')
    store.set(slot, 'fills', [])
    store.set(slot, 'description', 'd'.repeat(50))
    expect(store.ownFields(slot)).toEqual({ name: 'Card' })
    store.set(slot, 'name', 'Rectangle')
    expect(store.ownFields(slot)).toEqual({})
    store.set(slot, 'name', 'Card')
    store.clear(slot, 'name')
    expect(store.get(slot, 'name')).toBe('Rectangle')
    store.dispose()
  })

  test('keeps place and size in number columns', () => {
    const store = newStore()
    const slot = store.create('1:1')
    expect(store.number(slot, 'opacity')).toBe(1)
    store.setNumber(slot, 'x', 12.25)
    store.set(slot, 'width', 300)
    expect(store.get(slot, 'x')).toBe(12.25)
    expect(store.number(slot, 'width')).toBe(300)
    expect(() => store.set(slot, 'y', 'ten')).toThrow()
    expect(store.ownFields(slot)).toEqual({})
    store.dispose()
  })

  test('keeps the tree and frees deleted layers', () => {
    const store = newStore()
    const [page, frame, text] = ['0:1', '1:1', '1:2'].map((id) => store.create(id))
    store.insertChild(page, frame)
    store.insertChild(frame, text)
    expect(store.children(page)).toEqual([frame])
    expect(store.parent(text)).toBe(frame)
    expect(store.parent(page)).toBeUndefined()
    expect(() => store.insertChild(text, page)).toThrow('inside itself')
    expect(() => store.create('1:1')).toThrow('already has the id')
    store.insertChild(page, text, 0)
    expect(store.children(page)).toEqual([text, frame])
    store.delete(page)
    expect(store.slotOf('0:1')).toBeUndefined()
    expect(store.slotOf('1:2')).toBe(text)
    expect(store.idOf(text)).toBe('1:2')
    expect(store.parent(text)).toBeUndefined()
    expect(store.size).toBe(2)
    expect(store.slots()).toEqual([frame, text])
    store.dispose()
  })

  test('sets many fields in one call', () => {
    const store = newStore()
    store.setDefault('visible', true)
    const slot = store.create('1:1')
    store.setFields(slot, { name: 'Card', x: 4, visible: true, fills: [{ type: 'SOLID' }] })
    expect(store.ownFields(slot)).toEqual({ name: 'Card', fills: [{ type: 'SOLID' }] })
    expect(store.number(slot, 'x')).toBe(4)
    expect(() => store.setFields(slot, { y: 'up' })).toThrow()
    store.dispose()
  })

  test('refuses what would not read back as it was', () => {
    const store = newStore()
    const slot = store.create('1:1')
    for (const value of [new Map(), new Date(0), '\uD800', [new Float32Array(1)]])
      expect(() => store.set(slot, 'field', value as never)).toThrow(TypeError)
    expect(store.get(slot, 'field')).toBeUndefined()
    store.dispose()
  })

  test('keeps bytes many layers share once', () => {
    const store = newStore()
    const outline = new Uint8Array(10_000).fill(7)
    const slots = Array.from({ length: 50 }, (_, index) => store.create(`1:${index}`))
    for (const slot of slots) store.set(slot, 'outline', outline)
    expect(store.byteSize).toBeLessThan(20_000)
    for (const slot of slots) expect(store.get(slot, 'outline')).toEqual(outline)
    store.dispose()
  })

  test('stores hold separate layers', () => {
    const [first, second] = [newStore(), newStore()]
    first.create('1:1')
    expect(second.slotOf('1:1')).toBeUndefined()
    first.dispose()
    second.dispose()
  })

  test('takes in a batch written elsewhere, under its own keys and blobs', () => {
    const store = newStore()
    // Keys and a blob of its own first, so that none has the number it has in the batch.
    const own = store.create('own')
    store.set(own, 'locked', true)
    store.set(own, 'bytes', new Uint8Array(100).fill(1))
    store.setDefault('name', 'Rectangle')

    const shared = new Uint8Array(100).fill(9)
    const layers: Record<string, Record<string, GraphValue>> = {
      '1:1': { name: 'Card', x: 12.5, bytes: shared, fills: [{ type: 'SOLID', opacity: 0.5 }] },
      '1:2': { name: 'Rectangle', locked: false, bytes: shared, nested: { a: [1, null, 'é'] } }
    }
    const writer = new LayerBatchWriter()
    for (const [id, fields] of Object.entries(layers)) expect(writer.add(id, fields)).toBe(true)
    const batch = structuredClone(writer.finish())
    expect(batch.blobs).toHaveLength(1)

    const slots = store.loadBatch(batch)
    expect(slots).toHaveLength(2)
    expect(store.number(slots[0], 'x')).toBe(12.5)
    for (const [index, fields] of Object.values(layers).entries())
      for (const [field, value] of Object.entries(fields))
        expect(store.get(slots[index], field)).toEqual(value)
    expect(store.ownFields(slots[1])).not.toHaveProperty('name')
    expect(store.ownFields(own)).toEqual({ locked: true, bytes: new Uint8Array(100).fill(1) })

    const [first, second] = store.readFields(slots, ['name', 'nested'])
    expect(first).toEqual({ name: 'Card' })
    expect(second).toEqual({ name: 'Rectangle', nested: { a: [1, null, 'é'] } })
    store.dispose()
  })

  test('adds none of a batch that is cut short', () => {
    const store = newStore()
    const writer = new LayerBatchWriter()
    writer.add('1:1', { name: 'Whole' })
    writer.add('1:2', { name: 'Cut' })
    const batch = writer.finish()
    expect(() => store.loadBatch({ ...batch, layers: batch.layers.slice(0, -2) })).toThrow()
    expect(store.size).toBe(0)
    store.dispose()
  })
})
