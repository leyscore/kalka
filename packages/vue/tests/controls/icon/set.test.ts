import { describe, expect, test } from 'bun:test'

import { createApp, effectScope, shallowReactive } from 'vue'

import { createDefaultEditorState, createEditor } from '@kalka/core/editor'
import { SceneGraph, withIcon, type SceneNode } from '@kalka/scene-graph'

import { useIconSet } from '#vue/controls/icon/set'
import { EDITOR_KEY } from '#vue/editor/context'

function setup() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const state = shallowReactive(createDefaultEditorState(page.id))
  const editor = createEditor({ graph, state })
  const app = createApp({ render: () => null })
  app.provide(EDITOR_KEY, editor)
  const scope = effectScope()
  const iconSet = app.runWithContext(() => scope.run(() => useIconSet()))
  if (!iconSet) throw new Error('The icon set did not start')
  const dispose = () => {
    scope.stop()
    editor.dispose()
  }
  const icon = (parentId: string, name: string) => {
    const frame = graph.createNode('FRAME', parentId, { name })
    editor.updateNode(frame.id, { pluginData: withIcon(frame, { name }) })
    return frame
  }
  const names = () => iconSet.icons.value.map((node: SceneNode) => node.name)
  return { graph, page, state, editor, iconSet, icon, names, dispose }
}

describe('icon set scope', () => {
  test('follows icons added, swapped, moved and deleted, and ignores other edits', () => {
    const { graph, page, state, editor, iconSet, icon, names, dispose } = setup()
    try {
      const card = graph.createNode('FRAME', page.id, { name: 'Card' })
      const other = graph.createNode('FRAME', page.id, { name: 'Other' })
      const cat = icon(card.id, 'lucide:cat')
      expect(names()).toEqual(['lucide:cat'])

      const dog = icon(other.id, 'mdi:dog')
      expect(names()).toEqual(['lucide:cat', 'mdi:dog'])
      expect(iconSet.prefixes.value).toEqual({ lucide: 1, mdi: 1 })

      const before = iconSet.icons.value
      editor.updateNode(card.id, { name: 'Renamed' })
      state.sceneVersion++
      expect(iconSet.icons.value).toBe(before)

      editor.updateNode(dog.id, { pluginData: withIcon(dog, { name: 'lucide:dog' }) })
      expect(iconSet.prefixes.value).toEqual({ lucide: 2 })

      // A selection scopes the icons to it; a layer moved into it brings its icons along.
      state.selectedIds = new Set([card.id])
      expect(names()).toEqual(['lucide:cat'])
      expect(iconSet.wholePage.value).toBe(false)
      graph.reparentNode(other.id, card.id)
      expect(names()).toEqual(['lucide:cat', 'mdi:dog'])

      // Back on the whole page, the icons found before are kept, until an icon goes.
      state.selectedIds = new Set()
      const onPage = iconSet.icons.value
      state.selectedIds = new Set([card.id])
      void iconSet.icons.value
      state.selectedIds = new Set()
      expect(iconSet.icons.value).toBe(onPage)
      state.selectedIds = new Set([card.id])

      graph.deleteNode(cat.id)
      expect(names()).toEqual(['mdi:dog'])

      // An icon deleted outside the selection is gone from the page too.
      const stray = icon(page.id, 'lucide:star')
      state.selectedIds = new Set()
      expect(names()).toEqual(['mdi:dog', 'lucide:star'])
      state.selectedIds = new Set([card.id])
      expect(names()).toEqual(['mdi:dog'])
      graph.deleteNode(stray.id)
      state.selectedIds = new Set()
      expect(names()).toEqual(['mdi:dog'])

      editor.updateNode(dog.id, { pluginData: withIcon(dog, null) })
      expect(names()).toEqual([])
    } finally {
      dispose()
    }
  })
})
