import type { SelectSameKind } from '@kalka/core/editor'

import type { CommandDefinition, CommandMessages } from '#vue/editor/commands/types'

/** Edit ▸ Select all with same: every layer of the page sharing one trait of the selection. */
const selectSame = (kind: SelectSameKind, name: keyof CommandMessages): CommandDefinition => ({
  name,
  when: 'canSelectMatching',
  run: ({ editor }) => editor.selectAllWithSame(kind)
})

export const SELECT_COMMANDS = {
  'selection.selectAll': {
    name: 'selectAll',
    shortcut: 'MOD+A',
    keybinding: '$mod+KeyA',
    when: 'canSelectAll',
    run: ({ editor }) => editor.selectAll()
  },
  'selection.selectInverse': {
    name: 'selectInverse',
    shortcut: 'MOD+SHIFT+A',
    keybinding: '$mod+Shift+KeyA',
    when: 'canSelectAll',
    run: ({ editor }) => editor.selectInverse()
  },
  'selection.selectMatchingLayers': {
    name: 'selectMatchingLayers',
    shortcut: 'MOD+ALT+A',
    keybinding: '$mod+Alt+KeyA',
    when: 'canSelectMatching',
    run: ({ editor }) => editor.selectMatchingLayers()
  },
  'selection.selectSameFill': selectSame('fill', 'selectSameFill'),
  'selection.selectSameStroke': selectSame('stroke', 'selectSameStroke'),
  'selection.selectSameEffect': selectSame('effect', 'selectSameEffect'),
  'selection.selectSameText': selectSame('text', 'selectSameText'),
  'selection.selectSameFont': selectSame('font', 'selectSameFont'),
  'selection.selectSameInstance': selectSame('instance', 'selectSameInstance'),
  'selection.selectSameProperties': selectSame('properties', 'selectSameProperties')
} satisfies Record<string, CommandDefinition>
