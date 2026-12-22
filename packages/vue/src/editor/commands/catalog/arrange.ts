import type { CommandDefinition } from '#vue/editor/commands/types'

type Axis = 'horizontal' | 'vertical'

const flip =
  (axis: Axis): CommandDefinition['run'] =>
  ({ editor, selection }) =>
    editor.flipNodes([...selection.selectedIds.value], axis)

const distribute =
  (axis: Axis): CommandDefinition['run'] =>
  ({ editor, selection }) =>
    editor.distributeNodes([...selection.selectedIds.value], axis)

const rotate =
  (degrees: number): CommandDefinition['run'] =>
  ({ editor, selection }) =>
    editor.rotateNodes([...selection.selectedIds.value], degrees)

/** Commands on where layers stand: their stacking order, orientation and spacing. */
export const ARRANGE_COMMANDS = {
  'selection.bringForward': {
    name: 'bringForward',
    shortcut: 'MOD+]',
    keybinding: '$mod+BracketRight',
    contextTestId: 'context-bring-forward',
    when: 'canBringToFront',
    run: ({ editor }) => editor.bringForward()
  },
  'selection.bringToFront': {
    name: 'bringToFront',
    shortcut: ']',
    // Figma's ⌥⌘] works as well as the bracket alone.
    keybinding: ['BracketRight', '$mod+Alt+BracketRight'],
    contextTestId: 'context-bring-to-front',
    when: 'canBringToFront',
    run: ({ editor }) => editor.bringToFront()
  },
  'selection.sendBackward': {
    name: 'sendBackward',
    shortcut: 'MOD+[',
    keybinding: '$mod+BracketLeft',
    contextTestId: 'context-send-backward',
    when: 'canSendToBack',
    run: ({ editor }) => editor.sendBackward()
  },
  'selection.sendToBack': {
    name: 'sendToBack',
    shortcut: '[',
    keybinding: ['BracketLeft', '$mod+Alt+BracketLeft'],
    contextTestId: 'context-send-to-back',
    when: 'canSendToBack',
    run: ({ editor }) => editor.sendToBack()
  },
  'selection.flipHorizontal': {
    name: 'flipHorizontal',
    shortcut: 'SHIFT+H',
    keybinding: 'Shift+KeyH',
    contextTestId: 'context-flip-horizontal',
    when: 'canFlip',
    run: flip('horizontal')
  },
  'selection.flipVertical': {
    name: 'flipVertical',
    shortcut: 'SHIFT+V',
    keybinding: 'Shift+KeyV',
    contextTestId: 'context-flip-vertical',
    when: 'canFlip',
    run: flip('vertical')
  },
  'selection.rotate180': { name: 'rotate180', when: 'canFlip', run: rotate(180) },
  // The properties panel's quarter turn also goes by 90: Figma's Rotate 90° right.
  'selection.rotateRight': { name: 'rotateRight', when: 'canFlip', run: rotate(90) },
  'selection.rotateLeft': { name: 'rotateLeft', when: 'canFlip', run: rotate(-90) },
  // Figma's ⌥⇧H and ⌥⇧V go by the key's position, as Option makes the letter another character.
  'selection.distributeHorizontal': {
    name: 'distributeHorizontal',
    shortcut: 'ALT+SHIFT+H',
    keybinding: 'Alt+Shift+KeyH',
    when: 'canDistribute',
    run: distribute('horizontal')
  },
  'selection.distributeVertical': {
    name: 'distributeVertical',
    shortcut: 'ALT+SHIFT+V',
    keybinding: 'Alt+Shift+KeyV',
    when: 'canDistribute',
    run: distribute('vertical')
  },
  // Figma's ⌃⌥T: Control itself, since $mod+Alt+T centres text where Ctrl is the modifier.
  'selection.tidyUp': {
    name: 'tidyUp',
    shortcut: 'CTRL+ALT+T',
    keybinding: 'Control+Alt+KeyT',
    when: 'canTidy',
    run: ({ editor, selection }) => editor.tidyNodes([...selection.selectedIds.value])
  }
} satisfies Record<string, CommandDefinition>
