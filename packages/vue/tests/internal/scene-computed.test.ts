import { describe, expect, test } from 'bun:test'

import { liveEditor } from '#vue-tests/helpers/live-editor'

import { useStableSceneComputed } from '#vue/internal/scene-computed/use'

describe('stable scene state', () => {
  test('keeps its value while the scene changes elsewhere, and follows a real change', () => {
    const { editor, graph, page, inside, close } = liveEditor()
    const layer = graph.createNode('RECTANGLE', page.id, { name: 'Card' })
    const other = graph.createNode('RECTANGLE', page.id, { name: 'Other' })
    try {
      const names = inside(() => useStableSceneComputed(() => [graph.getNode(layer.id)?.name]))
      const first = names.value
      editor.updateNode(other.id, { name: 'Renamed' })
      editor.state.sceneVersion++
      expect(names.value).toBe(first)

      editor.updateNode(layer.id, { name: 'Hero' })
      editor.state.sceneVersion++
      expect(names.value).toEqual(['Hero'])
    } finally {
      close()
    }
  })
})
