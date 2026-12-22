import type { Editor } from '@kalka/core/editor'

import { withCanvasKit } from '#vue/canvas/offscreen'
import type { CommandDefinition, CommandMessages } from '#vue/editor/commands/types'

/** Skia computes the new outline, and loads the first time one is asked for. */
const reshape =
  (change: (editor: Editor) => unknown): CommandDefinition['run'] =>
  ({ editor }) =>
    void withCanvasKit(editor, () => void change(editor))

/** A boolean operation answers to Option, Shift and its initial. */
const boolean = (
  operation: Parameters<Editor['booleanOperationSelected']>[0],
  initial: string,
  name: keyof CommandMessages
): CommandDefinition => ({
  name,
  shortcut: `ALT+SHIFT+${initial}`,
  keybinding: `Alt+Shift+Key${initial}`,
  contextTestId: `context-boolean-${operation.toLowerCase()}`,
  when: 'canBooleanOperation',
  run: reshape((editor) => editor.booleanOperationSelected(operation))
})

/** Commands on what layers are drawn as: combined shapes, outlines, paints and opacity. */
export const SHAPE_COMMANDS = {
  'selection.booleanUnion': boolean('UNION', 'U', 'unionSelection'),
  'selection.booleanSubtract': boolean('SUBTRACT', 'S', 'subtractSelection'),
  'selection.booleanIntersect': boolean('INTERSECT', 'I', 'intersectSelection'),
  'selection.booleanExclude': boolean('EXCLUDE', 'E', 'excludeSelection'),
  'selection.flatten': {
    name: 'flattenSelection',
    shortcut: 'MOD+E',
    // Both of Figma's: ⌘E and ⌥⇧F.
    keybinding: ['$mod+KeyE', 'Alt+Shift+KeyF'],
    contextTestId: 'context-flatten',
    when: 'canFlatten',
    run: reshape((editor) => editor.flattenSelected())
  },
  'selection.outlineText': {
    name: 'outlineText',
    contextTestId: 'context-outline-text',
    when: 'canOutlineText',
    run: reshape((editor) => editor.outlineTextSelected())
  },
  'selection.outlineStroke': {
    name: 'outlineStroke',
    shortcut: 'MOD+ALT+O',
    keybinding: '$mod+Alt+KeyO',
    contextTestId: 'context-outline-stroke',
    when: 'canOutlineStroke',
    run: reshape((editor) => editor.outlineStrokeSelected())
  },
  'selection.swapFillAndStroke': {
    name: 'swapFillAndStroke',
    shortcut: 'SHIFT+X',
    keybinding: 'Shift+KeyX',
    when: 'canFlip',
    run: ({ editor }) => editor.swapFillAndStrokeSelected()
  },
  // Figma's ⌥/ and ⇧/ go by the key's position: both modifiers change what / types.
  'selection.removeFill': {
    name: 'removeFill',
    shortcut: 'ALT+/',
    keybinding: 'Alt+Slash',
    when: 'canFlip',
    run: ({ editor }) => editor.removeFillSelected()
  },
  'selection.removeStroke': {
    name: 'removeStroke',
    shortcut: 'SHIFT+/',
    keybinding: 'Shift+Slash',
    when: 'canFlip',
    run: ({ editor }) => editor.removeStrokeSelected()
  },
  // The keyboard gathers the digits typed, then runs this with the opacity they make.
  'selection.setOpacity': {
    name: 'setOpacity',
    shortcut: '1-9, 0',
    when: 'canSetOpacity',
    run: ({ editor, opacityTarget }) => {
      const { value, coalesceKey } = opacityTarget()
      editor.setOpacity(value, coalesceKey)
    }
  }
} satisfies Record<string, CommandDefinition>
