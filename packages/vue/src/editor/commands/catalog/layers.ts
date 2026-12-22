import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

import type { CommandDefinition } from '#vue/editor/commands/types'

/** Figma's name for the group that Use as mask makes of several layers. */
const MASK_GROUP_NAME = 'Mask group'
const MASK_STEP = 'Use as mask'

/**
 * The layer that masks the others: the one furthest back when the selection shares a parent,
 * else the first one selected.
 */
function maskOf(editor: Editor): SceneNode | undefined {
  const nodes = editor.getSelectedNodes()
  const first = nodes.at(0)
  if (!first?.parentId || nodes.some((node) => node.parentId !== first.parentId)) return first
  const ids = new Set(nodes.map((node) => node.id))
  return editor.graph.getChildren(first.parentId).find((sibling) => ids.has(sibling.id)) ?? first
}

function toggleMask(editor: Editor): void {
  const mask = maskOf(editor)
  if (!mask) return
  const setMask = (isMask: boolean) =>
    editor.updateNodeWithUndo(mask.id, { isMask }, isMask ? MASK_STEP : 'Remove mask')
  if (mask.isMask || editor.getSelectedNodes().length === 1) {
    setMask(!mask.isMask)
    return
  }
  // Several layers go into a group of their own, so the layers panel shows what masks what.
  editor.undo.runBatch(MASK_STEP, () => {
    const group = editor.groupSelected()
    if (group) editor.updateNodeWithUndo(group, { name: MASK_GROUP_NAME }, MASK_STEP)
    setMask(true)
  })
}

/** Commands on the selected layers as wholes: copies, groups, frames, masks and what shows. */
export const LAYER_COMMANDS = {
  'selection.duplicate': {
    name: 'duplicate',
    shortcut: 'MOD+D',
    keybinding: '$mod+KeyD',
    contextTestId: 'context-duplicate',
    when: 'canDuplicate',
    run: ({ editor }) => editor.duplicateSelected()
  },
  // The keyboard decides what Backspace deletes, a layer or a point of a path, so nothing binds.
  'selection.delete': {
    name: 'delete',
    shortcut: '⌫',
    contextTestId: 'context-delete',
    when: 'canDelete',
    run: ({ editor }) => editor.deleteSelected()
  },
  'selection.group': {
    name: 'groupSelection',
    shortcut: 'MOD+G',
    keybinding: '$mod+KeyG',
    contextTestId: 'context-group',
    when: 'canGroup',
    run: ({ editor }) => editor.groupSelected()
  },
  'selection.ungroup': {
    name: 'ungroup',
    shortcut: 'MOD+SHIFT+G',
    keybinding: '$mod+Shift+KeyG',
    when: 'canUngroup',
    run: ({ editor }) => editor.ungroupSelected()
  },
  'selection.frameSelection': {
    name: 'frameSelection',
    shortcut: 'MOD+ALT+G',
    keybinding: '$mod+Alt+KeyG',
    contextTestId: 'context-frame-selection',
    when: 'canFrameSelection',
    run: ({ editor }) => editor.frameSelection()
  },
  'selection.removeFrame': {
    name: 'removeFrame',
    when: 'canRemoveFrame',
    run: ({ editor }) => editor.removeFrameSelected()
  },
  'selection.resizeToFit': {
    name: 'resizeToFit',
    shortcut: 'MOD+ALT+SHIFT+R',
    keybinding: '$mod+Alt+Shift+KeyR',
    when: 'canResizeToFit',
    run: ({ editor }) => editor.resizeToFitSelected()
  },
  'selection.wrapInAutoLayout': {
    name: 'addAutoLayout',
    shortcut: 'SHIFT+A',
    keybinding: 'Shift+KeyA',
    when: 'canWrapInAutoLayout',
    run: ({ editor }) => editor.wrapInAutoLayout()
  },
  'selection.toggleMask': {
    name: (editor) => (maskOf(editor)?.isMask ? 'removeMask' : 'useAsMask'),
    shortcut: 'MOD+ALT+M',
    keybinding: ['Control+Meta+KeyM', '$mod+Alt+KeyM'],
    contextTestId: 'context-toggle-mask',
    when: 'canToggleMask',
    run: ({ editor }) => toggleMask(editor)
  },
  'selection.toggleVisibility': {
    name: 'showHide',
    shortcut: 'MOD+SHIFT+H',
    keybinding: '$mod+Shift+KeyH',
    contextTestId: 'context-toggle-visibility',
    when: 'canToggleVisibility',
    run: ({ editor }) => editor.toggleVisibility()
  },
  'selection.toggleLock': {
    name: 'lockUnlock',
    shortcut: 'MOD+SHIFT+L',
    keybinding: '$mod+Shift+KeyL',
    contextTestId: 'context-toggle-lock',
    when: 'canToggleLock',
    run: ({ editor }) => editor.toggleLock()
  },
  'selection.hideOtherLayers': {
    name: 'hideOtherLayers',
    when: 'canFlip',
    run: ({ editor }) => editor.hideOtherLayers()
  },
  'selection.moveToPage': {
    name: 'moveToPage',
    when: 'canMoveToPage',
    run: ({ moveToFirstOtherPage }) => moveToFirstOtherPage()
  }
} satisfies Record<string, CommandDefinition>
