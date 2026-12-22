import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

type ListKey = 'fills' | 'strokes' | 'effects'
type ListItem<K extends ListKey> = SceneNode[K][number]

/** Undoable edits of the item at one index of a paint or effect list, on every target layer. */
export function createListItemEdits(editor: Editor, targetNodes: () => SceneNode[]) {
  function edit<K extends ListKey>(
    key: K,
    label: string,
    change: (items: ListItem<K>[]) => ListItem<K>[] | undefined
  ) {
    for (const node of targetNodes()) {
      const items = change([...(node[key] as ListItem<K>[])])
      if (items) editor.updateNodeWithUndo(node.id, { [key]: items }, label)
    }
  }

  return {
    updateArrayItem<K extends ListKey>(
      key: K,
      index: number,
      patch: Partial<ListItem<K>>,
      label: string
    ) {
      edit(key, label, (items) => items.with(index, { ...items[index], ...patch }))
    },
    removeArrayItem(key: ListKey, index: number, label: string) {
      edit(key, label, (items) => items.toSpliced(index, 1))
    },
    toggleArrayVisibility(key: ListKey, index: number) {
      edit(key, `Toggle ${key} visibility`, (items) => {
        const item = items.at(index)
        return item && items.with(index, { ...item, visible: !item.visible })
      })
    }
  }
}
