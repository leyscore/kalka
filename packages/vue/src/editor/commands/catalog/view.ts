import type { CommandDefinition } from '#vue/editor/commands/types'

/** Each zoom answers to its digit with Shift, as in Figma, and with ⌘ or Ctrl. */
const zoomKeys = (digit: 0 | 1 | 2) => ({
  shortcut: `SHIFT+${digit}`,
  keybinding: [`$mod+Digit${digit}`, `Shift+Digit${digit}`]
})

export const VIEW_COMMANDS = {
  'view.zoom100': {
    name: 'zoomTo100',
    ...zoomKeys(0),
    run: ({ editor }) => editor.zoomTo100()
  },
  'view.zoomFit': {
    name: 'zoomToFit',
    ...zoomKeys(1),
    run: ({ editor }) => editor.zoomToFit({ animate: true })
  },
  'view.zoomSelection': {
    name: 'zoomToSelection',
    ...zoomKeys(2),
    when: 'canZoomToSelection',
    // As in Figma, a small selection fills the view even past 100%.
    run: ({ editor }) => editor.zoomToSelection(Number.POSITIVE_INFINITY, { animate: true })
  }
} satisfies Record<string, CommandDefinition>
