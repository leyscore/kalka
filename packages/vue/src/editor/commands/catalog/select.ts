import type { SelectSameKind } from '@kalka/core/editor'

import { commandSpecs, type CommandLabel, type CommandSpec } from '#vue/editor/commands/spec'

/** One of Edit ▸ Select all with same …. */
function selectSame(kind: SelectSameKind, label: CommandLabel): CommandSpec {
  return {
    label,
    needs: 'canSelectMatching',
    run: ({ editor }) => editor.selectAllWithSame(kind)
  }
}

export const selectCommands = commandSpecs({
  'selection.selectAll': {
    label: 'selectAll',
    needs: 'canSelectAll',
    shortcut: 'MOD+A',
    run: ({ editor }) => editor.selectAll()
  },
  'selection.selectInverse': {
    label: 'selectInverse',
    needs: 'canSelectAll',
    shortcut: 'MOD+SHIFT+A',
    run: ({ editor }) => editor.selectInverse()
  },
  'selection.selectMatchingLayers': {
    label: 'selectMatchingLayers',
    needs: 'canSelectMatching',
    shortcut: 'MOD+ALT+A',
    run: ({ editor }) => editor.selectMatchingLayers()
  },
  'selection.selectSameFill': selectSame('fill', 'selectSameFill'),
  'selection.selectSameStroke': selectSame('stroke', 'selectSameStroke'),
  'selection.selectSameEffect': selectSame('effect', 'selectSameEffect'),
  'selection.selectSameText': selectSame('text', 'selectSameText'),
  'selection.selectSameFont': selectSame('font', 'selectSameFont'),
  'selection.selectSameInstance': selectSame('instance', 'selectSameInstance'),
  'selection.selectSameProperties': selectSame('properties', 'selectSameProperties')
})
