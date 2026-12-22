import { describe, expect, test } from 'bun:test'

import { expectDefined } from './helpers/assert'
import { box, stage } from './helpers/stage'

describe('a layer from a file notes the fields that were edited since', () => {
  test('once each, in the order they were first edited', () => {
    const { graph, layer } = stage(box('Box'))
    const { id } = layer('Box')
    graph.updateNode(id, { width: 200, fills: [] })
    graph.updateNode(id, { width: 240, opacity: 0.5 })
    expect(layer('Box').source.editedFields).toEqual(['width', 'fills', 'opacity'])
  })

  test('but not while the file is read', () => {
    const { graph, layer } = stage(box('Box'))
    graph.preserveSourceMetadataDuring(() => graph.updateNode(layer('Box').id, { width: 200 }))
    expect(layer('Box').source.editedFields).toEqual([])
  })

  test('and a copy goes on from there on its own', () => {
    const { graph, page, layer } = stage(box('Box'))
    const original = layer('Box')
    graph.updateNode(original.id, { width: 200 })
    const copy = expectDefined(graph.cloneTree(original.id, page), 'the copy')
    graph.updateNode(copy.id, { height: 300 })
    const edited = [original, copy].map(({ source }) => source.editedFields)
    expect(edited).toEqual([['width'], ['width', 'height']])
  })
})
