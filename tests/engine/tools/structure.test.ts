import { expect, test } from 'bun:test'

import { Workbench } from '#tests/helpers/workbench'

test('delete_node removes a layer', () => {
  const bench = new Workbench()
  const id = bench.add('RECTANGLE')
  bench.run('delete_node', { id })
  expect(bench.graph.hasNode(id)).toBe(false)
  expect(bench.figma.getNodeById(id)).toBeNull()
})

test('clone_node makes another layer of the same name', () => {
  const bench = new Workbench()
  const id = bench.add('RECTANGLE', { name: 'Original' })
  const clone = bench.run('clone_node', { id })
  expect(clone.name).toBe('Original')
  expect(clone.id).not.toBe(id)
})

test('rename_node gives a layer a name', () => {
  const bench = new Workbench()
  const id = bench.add('RECTANGLE')
  bench.run('rename_node', { id, name: 'My Rectangle' })
  expect(bench.stored(id).name).toBe('My Rectangle')
})

test('reparent_node moves a layer into a frame', () => {
  const bench = new Workbench()
  const [frame, id] = [bench.add('FRAME'), bench.add('RECTANGLE')]
  bench.run('reparent_node', { id, parent_id: frame })
  expect(bench.stored(frame).childIds).toEqual([id])
})

test('group_nodes puts the layers in a group of their own', () => {
  const bench = new Workbench()
  const ids = [bench.add('RECTANGLE'), bench.add('RECTANGLE')]
  const group = bench.run<{ id: string; type: string }>('group_nodes', { ids })
  expect(group.type).toBe('GROUP')
  expect(new Set(bench.stored(group.id).childIds)).toEqual(new Set(ids))
})
