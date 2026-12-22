import { describe, expect, test } from 'bun:test'

import { createApp } from 'vue'

import { createEditor } from '@kalka/core/editor'

import { COMMAND_CATALOG } from '#vue/editor/commands/catalog'
import { EDITOR_COMMAND_METADATA } from '#vue/editor/commands/metadata'
import { useEditorCommands } from '#vue/editor/commands/use'
import { EDITOR_KEY } from '#vue/editor/context'

function setup(layers: number) {
  const editor = createEditor()
  const ids = Array.from(
    { length: layers },
    (_, index) => editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { x: index }).id
  )
  editor.select(ids)
  const app = createApp({ render: () => null })
  app.provide(EDITOR_KEY, editor)
  return { editor, ids, ...app.runWithContext(() => useEditorCommands()) }
}

describe('the command catalog', () => {
  test('gives each key combination to one command', () => {
    const bindings = Object.values(EDITOR_COMMAND_METADATA).flatMap(
      ({ keybinding = [] }) => keybinding
    )
    expect(new Set(bindings).size).toBe(bindings.length)
  })

  test('listens for the keys it shows, by their place on the keyboard', () => {
    expect(EDITOR_COMMAND_METADATA['selection.toggleVisibility']).toMatchObject({
      shortcut: 'MOD+SHIFT+H',
      keybinding: '$mod+Shift+KeyH'
    })
    expect(EDITOR_COMMAND_METADATA['selection.bringToFront'].keybinding).toEqual([
      'BracketRight',
      '$mod+Alt+BracketRight'
    ])
    expect(EDITOR_COMMAND_METADATA['view.zoom100'].keybinding).toEqual([
      '$mod+Digit0',
      'Shift+Digit0'
    ])
  })

  test('leaves the keys the canvas handles itself unbound', () => {
    expect(EDITOR_COMMAND_METADATA['selection.delete']).toMatchObject({ shortcut: '⌫' })
    expect(EDITOR_COMMAND_METADATA['selection.delete'].keybinding).toBeUndefined()
  })
})

describe('editor commands', () => {
  test('binds every command of the catalog, each with a label', () => {
    const { commands } = setup(1)
    expect(Object.keys(commands)).toEqual(Object.keys(COMMAND_CATALOG))
    expect(Object.values(commands).filter(({ label }) => !label)).toEqual([])
  })

  test('runs a command only when the selection allows it', () => {
    const { editor, runCommand } = setup(1)
    runCommand('selection.group')
    expect(editor.getSelectedNode()?.type).toBe('RECTANGLE')
    runCommand('selection.duplicate')
    expect(editor.graph.getChildren(editor.state.currentPageId)).toHaveLength(2)
  })

  test('masks several layers in a group of their own with the one at the back', () => {
    const { editor, ids, getCommand, runCommand } = setup(2)
    editor.select(ids.toReversed())
    runCommand('selection.toggleMask')
    expect(editor.getSelectedNode()).toMatchObject({ type: 'GROUP', name: 'Mask group' })
    expect(ids.map((id) => editor.graph.getNode(id)?.isMask)).toEqual([true, false])

    editor.select([ids[0]])
    expect(getCommand('selection.toggleMask').label).toBe('Remove mask')
    runCommand('selection.toggleMask')
    expect(editor.graph.getNode(ids[0])?.isMask).toBe(false)
  })

  test('sets the opacity it was last given', () => {
    const { editor, setOpacityTarget, runCommand } = setup(1)
    setOpacityTarget(0.4)
    runCommand('selection.setOpacity')
    expect(editor.getSelectedNode()?.opacity).toBe(0.4)
  })
})
