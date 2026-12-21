import type { EditorStore } from '@/app/editor/active-store'

/** The layers one local edit touched, by what it did to them. */
export interface LocalEdit {
  /** Created, or with changed properties: their own fields are written. */
  changed: Set<string>
  /** Created, moved or reordered: their parent entry and order key are written. */
  placed: Set<string>
  /** Parents whose child list was set directly, as a rollback does. */
  reordered: Set<string>
  /** Parents that layers left. */
  previousParents: Set<string>
  deleted: Set<string>
}

export function createLocalEdit(changed: Iterable<string> = []): LocalEdit {
  return {
    changed: new Set(changed),
    placed: new Set(),
    reordered: new Set(),
    previousParents: new Set(),
    deleted: new Set()
  }
}

/** Every layer an edit touched in any way. */
export function touchedLayers(edit: LocalEdit): Set<string> {
  return new Set([
    ...edit.changed,
    ...edit.placed,
    ...edit.deleted,
    ...edit.reordered,
    ...edit.previousParents
  ])
}

/**
 * Gathers the graph events of one edit and hands them over together once the edit is done, so a
 * move is written against the final order of its siblings. `ignores` tells which events are not
 * this person's, such as a peer's change being applied. Returns a stop that first hands over what
 * is still waiting: an edit made just before leaving reaches the room.
 */
export function collectLocalEdits(
  store: EditorStore,
  ignores: () => boolean,
  handOver: (edit: LocalEdit) => void
): () => void {
  let waiting: LocalEdit | null = null

  function flush() {
    const edit = waiting
    waiting = null
    if (edit) handOver(edit)
  }

  /** The edit an event belongs to, handed over when the code making it is done. */
  function current(): LocalEdit | null {
    if (ignores()) return null
    if (!waiting) {
      waiting = createLocalEdit()
      queueMicrotask(flush)
    }
    return waiting
  }

  const stops = [
    store.onEditorEvent('node:updated', (id, changes) => {
      const edit = current()
      // A `parentId` set directly, as restoring a checkpoint does, is found by comparing with
      // the shared tree; `childIds` set directly gives the children new order keys.
      edit?.changed.add(id)
      if ('childIds' in changes) edit?.reordered.add(id)
    }),
    store.onEditorEvent('node:created', ({ id }) => {
      const edit = current()
      edit?.changed.add(id)
      edit?.placed.add(id)
    }),
    store.onEditorEvent('nodes:loaded', (ids) => {
      const edit = current()
      for (const id of ids) {
        edit?.changed.add(id)
        edit?.placed.add(id)
      }
    }),
    store.onEditorEvent('node:reparented', (id, previousParentId) => {
      const edit = current()
      edit?.changed.add(id)
      edit?.placed.add(id)
      if (previousParentId) edit?.previousParents.add(previousParentId)
    }),
    store.onEditorEvent('node:reordered', (id, _parentId, _index, previousParentId) => {
      const edit = current()
      edit?.placed.add(id)
      if (previousParentId) edit?.previousParents.add(previousParentId)
    }),
    store.onEditorEvent('node:deleted', (id) => {
      current()?.deleted.add(id)
    })
  ]

  return () => {
    for (const stop of stops) stop()
    flush()
  }
}
