import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

import type { CommandSpec } from '#vue/editor/commands/spec'

/** The undo step's name, which the group and the mask inside it share. */
const USE_AS_MASK = 'Use as mask'
/** The group several layers go into, named as Figma names it. */
const MASK_GROUP = 'Mask group'

/**
 * The selected layer that masks, or would mask, the others: among siblings the one at the back,
 * otherwise the first selected.
 */
function maskLayer(editor: Editor): SceneNode | undefined {
  const layers = editor.getSelectedNodes()
  const first = layers.at(0)
  const parentId = first?.parentId
  if (!parentId || layers.some((layer) => layer.parentId !== parentId)) return first
  if (layers.length === 1) return first
  const selected = new Map(layers.map((layer) => [layer.id, layer]))
  const back = editor.graph.getChildren(parentId).find(({ id }) => selected.has(id))
  return back ? selected.get(back.id) : first
}

function toggleMask(editor: Editor): void {
  const layer = maskLayer(editor)
  if (!layer) return
  const { id, isMask } = layer
  const useAsMask = () => editor.updateNodeWithUndo(id, { isMask: true }, USE_AS_MASK)

  if (isMask) editor.updateNodeWithUndo(id, { isMask: false }, 'Remove mask')
  else if (editor.getSelectedNodes().length === 1) useAsMask()
  else {
    // A group of their own, as in Figma, so the layers panel shows which layer masks which.
    editor.undo.runBatch(USE_AS_MASK, () => {
      const group = editor.groupSelected()
      if (group) editor.updateNodeWithUndo(group, { name: MASK_GROUP }, USE_AS_MASK)
      useAsMask()
    })
  }
}

export const toggleMaskCommand: CommandSpec = {
  label: (editor) => (maskLayer(editor)?.isMask ? 'removeMask' : 'useAsMask'),
  needs: 'canToggleMask',
  shortcut: 'MOD+ALT+M',
  bindings: ['CTRL+META+M', 'MOD+ALT+M'],
  testId: 'context-toggle-mask',
  run: ({ editor }) => toggleMask(editor)
}
