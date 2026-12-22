import { commandSpecs, selectedIds, type CommandSpec } from '#vue/editor/commands/spec'

function rotate(degrees: number): Pick<CommandSpec, 'needs' | 'run'> {
  return {
    needs: 'canFlip',
    run: ({ editor }) => editor.rotateNodes(selectedIds(editor), degrees)
  }
}

/** Stacking order, then flips, quarter turns and spacing. */
export const arrangeCommands = commandSpecs({
  'selection.bringForward': {
    label: 'bringForward',
    needs: 'canBringToFront',
    shortcut: 'MOD+]',
    testId: 'context-bring-forward',
    run: ({ editor }) => editor.bringForward()
  },
  // Both of Figma's shortcuts, here and for Send to back.
  'selection.bringToFront': {
    label: 'bringToFront',
    needs: 'canBringToFront',
    shortcut: ']',
    bindings: [']', 'MOD+ALT+]'],
    testId: 'context-bring-to-front',
    run: ({ editor }) => editor.bringToFront()
  },
  'selection.sendBackward': {
    label: 'sendBackward',
    needs: 'canSendToBack',
    shortcut: 'MOD+[',
    testId: 'context-send-backward',
    run: ({ editor }) => editor.sendBackward()
  },
  'selection.sendToBack': {
    label: 'sendToBack',
    needs: 'canSendToBack',
    shortcut: '[',
    bindings: ['[', 'MOD+ALT+['],
    testId: 'context-send-to-back',
    run: ({ editor }) => editor.sendToBack()
  },

  'selection.flipHorizontal': {
    label: 'flipHorizontal',
    needs: 'canFlip',
    shortcut: 'SHIFT+H',
    testId: 'context-flip-horizontal',
    run: ({ editor }) => editor.flipNodes(selectedIds(editor), 'horizontal')
  },
  'selection.flipVertical': {
    label: 'flipVertical',
    needs: 'canFlip',
    shortcut: 'SHIFT+V',
    testId: 'context-flip-vertical',
    run: ({ editor }) => editor.flipNodes(selectedIds(editor), 'vertical')
  },
  'selection.rotate180': { label: 'rotate180', ...rotate(180) },
  'selection.rotateLeft': { label: 'rotateLeft', ...rotate(-90) },
  'selection.rotateRight': { label: 'rotateRight', ...rotate(90) },

  'selection.distributeHorizontal': {
    label: 'distributeHorizontal',
    needs: 'canDistribute',
    shortcut: 'ALT+SHIFT+H',
    run: ({ editor }) => editor.distributeNodes(selectedIds(editor), 'horizontal')
  },
  'selection.distributeVertical': {
    label: 'distributeVertical',
    needs: 'canDistribute',
    shortcut: 'ALT+SHIFT+V',
    run: ({ editor }) => editor.distributeNodes(selectedIds(editor), 'vertical')
  },
  // Control on every platform: Ctrl+Alt+T, with MOD, aligns text to the centre off macOS.
  'selection.tidyUp': {
    label: 'tidyUp',
    needs: 'canTidy',
    shortcut: 'CTRL+ALT+T',
    run: ({ editor }) => editor.tidyNodes(selectedIds(editor))
  }
})
