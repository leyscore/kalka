import type { Editor } from '@kalka/core/editor'

import { withCanvasKit } from '#vue/canvas/offscreen'
import { commandSpecs, type CommandSpec } from '#vue/editor/commands/spec'

/** Runs path work that Skia does, which loads CanvasKit the first time. */
function onPaths(work: (editor: Editor) => void): CommandSpec['run'] {
  return ({ editor }) => withCanvasKit(editor, () => work(editor))
}

/** Boolean operations, conversions to paths, and what a shape is painted with. */
export const shapeCommands = commandSpecs({
  'selection.booleanUnion': {
    label: 'unionSelection',
    needs: 'canBooleanOperation',
    shortcut: 'ALT+SHIFT+U',
    testId: 'context-boolean-union',
    run: onPaths((editor) => editor.booleanOperationSelected('UNION'))
  },
  'selection.booleanSubtract': {
    label: 'subtractSelection',
    needs: 'canBooleanOperation',
    shortcut: 'ALT+SHIFT+S',
    testId: 'context-boolean-subtract',
    run: onPaths((editor) => editor.booleanOperationSelected('SUBTRACT'))
  },
  'selection.booleanIntersect': {
    label: 'intersectSelection',
    needs: 'canBooleanOperation',
    shortcut: 'ALT+SHIFT+I',
    testId: 'context-boolean-intersect',
    run: onPaths((editor) => editor.booleanOperationSelected('INTERSECT'))
  },
  'selection.booleanExclude': {
    label: 'excludeSelection',
    needs: 'canBooleanOperation',
    shortcut: 'ALT+SHIFT+E',
    testId: 'context-boolean-exclude',
    run: onPaths((editor) => editor.booleanOperationSelected('EXCLUDE'))
  },

  // Both of Figma's shortcuts.
  'selection.flatten': {
    label: 'flattenSelection',
    needs: 'canFlatten',
    shortcut: 'MOD+E',
    bindings: ['MOD+E', 'ALT+SHIFT+F'],
    testId: 'context-flatten',
    run: onPaths((editor) => editor.flattenSelected())
  },
  'selection.outlineText': {
    label: 'outlineText',
    needs: 'canOutlineText',
    testId: 'context-outline-text',
    run: onPaths((editor) => editor.outlineTextSelected())
  },
  'selection.outlineStroke': {
    label: 'outlineStroke',
    needs: 'canOutlineStroke',
    shortcut: 'MOD+ALT+O',
    testId: 'context-outline-stroke',
    run: onPaths((editor) => editor.outlineStrokeSelected())
  },

  'selection.swapFillAndStroke': {
    label: 'swapFillAndStroke',
    needs: 'canFlip',
    shortcut: 'SHIFT+X',
    run: ({ editor }) => editor.swapFillAndStrokeSelected()
  },
  'selection.removeFill': {
    label: 'removeFill',
    needs: 'canFlip',
    shortcut: 'ALT+/',
    run: ({ editor }) => editor.removeFillSelected()
  },
  'selection.removeStroke': {
    label: 'removeStroke',
    needs: 'canFlip',
    shortcut: 'SHIFT+/',
    run: ({ editor }) => editor.removeStrokeSelected()
  },
  // The number keys belong to the app, which reads two digits typed in a row as one value.
  'selection.setOpacity': {
    label: 'setOpacity',
    needs: 'canSetOpacity',
    shortcut: '1-9, 0',
    bindings: [],
    run: ({ editor, opacity }) => {
      const { value, coalesceKey } = opacity()
      editor.setOpacity(value, coalesceKey)
    }
  }
})
