import type { SceneNode } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'

type TextStyle = Partial<Pick<SceneNode, 'fontWeight' | 'italic' | 'textDecoration'>>

/**
 * Bold, italic and underline for the selected texts. The first one decides which way the toggle
 * goes, so a mixed selection ends up all the same.
 */
export function createTextStyleActions(store: EditorStore) {
  function restyle(style: (first: SceneNode) => TextStyle) {
    const texts = store.selectedNodes.value.filter((node) => node.type === 'TEXT')
    if (texts.length === 0) return
    const changes = style(texts[0])
    for (const { id } of texts) store.updateNodeWithUndo(id, changes, 'Format text')
  }

  return {
    'text.bold': () => restyle((first) => ({ fontWeight: first.fontWeight >= 700 ? 400 : 700 })),
    'text.italic': () => restyle((first) => ({ italic: !first.italic })),
    'text.underline': () =>
      restyle((first) => ({
        textDecoration: first.textDecoration === 'UNDERLINE' ? 'NONE' : 'UNDERLINE'
      }))
  }
}
