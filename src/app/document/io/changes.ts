import { computed, ref } from 'vue'

import type { Editor } from '@kalka/core/editor'
import type { UndoEntry } from '@kalka/scene-graph'

/** Stands for the history of a save whose state was not captured, which history never returns to. */
const UNKNOWN_HISTORY: UndoEntry = { label: '', forward: () => undefined, inverse: () => undefined }

/** Edits, which a step of the history follows. */
const CONTENT_EVENTS = [
  'nodes:loaded',
  'node:created',
  'node:deleted',
  'node:reordered',
  'node:reparented'
] as const
/** Changes that no step follows. A font the document carries is outside the history, as its file. */
const OUTSIDE_EVENTS = ['graph:replaced', 'fonts:changed'] as const

/**
 * Content-only revisions: viewport repainting, layout, loading a page's layers, and recovery
 * never mark a document changed or saved. Autosave and recovery follow the same revision.
 *
 * A document whose history goes back to where it was saved, by undo or redo, is saved again,
 * unless something changed it outside the history since, such as a collaborator. An editor edit
 * records its step in the same task as the change, or, while text is being edited or an edit is
 * being coalesced, such as a picker drag, when that edit ends. A change no step follows within
 * its task, with neither of those open, is one made outside the history; one an open edit makes
 * waits for that edit's step, and keeps the document unsaved if the edit records none.
 */
export function createDocumentChanges(editor: Editor) {
  const revision = ref(0)
  const savedRevision = ref(0)
  /** The revision of the last change to the history, which accounts for the changes before it. */
  let historyRevision = 0
  /** The last content change, and the last one no history change accounted for. */
  let contentRevision = 0
  let outsideRevision = 0
  let savedHistory: UndoEntry | undefined = editor.undo.peekUndo()
  /** The history at each captured revision, for a save that finishes after later edits. */
  const capturedHistory = new Map<number, UndoEntry | undefined>()

  const dirty = computed(() => {
    if (revision.value === savedRevision.value) return false
    const saved = savedRevision.value
    if (outsideRevision > saved) return true
    if (contentRevision > Math.max(historyRevision, saved)) return true
    return editor.undo.peekUndo() !== savedHistory
  })

  const changed = () => {
    revision.value++
    outsideRevision = revision.value
  }
  const contentChanged = () => {
    if (editor.graph.isApplyingImportedState) return
    revision.value++
    contentRevision = revision.value
    const at = contentRevision
    // Text editing and coalesced edits record their step when they end, not with each change.
    if (editor.state.editingTextId !== null || editor.undo.isBatching) return
    queueMicrotask(() => {
      if (historyRevision < at) outsideRevision = Math.max(outsideRevision, at)
    })
  }
  // What a layout moves follows from the document. Either an edit asked for it, and has counted,
  // or a page was opened or a font came, which changes nothing.
  const updated = () => {
    if (!editor.graph.isApplyingLayout) contentChanged()
  }
  const historyChanged = () => {
    revision.value++
    historyRevision = revision.value
  }
  const stops = [
    ...CONTENT_EVENTS.map((event) => editor.onEditorEvent(event, contentChanged)),
    ...OUTSIDE_EVENTS.map((event) => editor.onEditorEvent(event, changed)),
    editor.onEditorEvent('node:updated', updated),
    editor.onEditorEvent('history:changed', historyChanged)
  ]

  function capture() {
    capturedHistory.set(revision.value, editor.undo.peekUndo())
    return revision.value
  }

  return {
    hasUnsavedChanges: () => dirty.value,
    /** The revision of the document as it is, and of its last saved state. */
    revision: () => revision.value,
    savedRevision: () => savedRevision.value,
    /** The revision as it is, for `markSaved` once a save of it ends. */
    capture,
    markSaved: (version = capture()) => {
      // A save of an earlier state that ends last does not take back a later save's state.
      if (version < savedRevision.value) return
      savedHistory = capturedHistory.has(version) ? capturedHistory.get(version) : UNKNOWN_HISTORY
      // A later save still in progress, such as a manual save overlapping an autosave, keeps its own.
      for (const captured of capturedHistory.keys()) {
        if (captured <= version) capturedHistory.delete(captured)
      }
      savedRevision.value = version
    },
    markChanged: changed,
    dispose: () => {
      for (const stop of stops) stop()
    }
  }
}
