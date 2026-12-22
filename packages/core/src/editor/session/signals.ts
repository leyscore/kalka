import { createNanoEvents } from 'nanoevents'

import type { EditorEventName, EditorEvents, EditorState } from '#core/editor/types'
import { emitNavigationTrace } from '#core/profiler'

type NavigationPhase = EditorState['navigation']['phase']

/** The phases in which the canvas moves; going from another phase to one starts a new movement. */
const MOVING: ReadonlySet<NavigationPhase> = new Set<NavigationPhase>(['pan', 'zoom', 'momentum'])

const sameItems = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item, index) => item === b[index])

/** Changes to an editor's state that its listeners are told about, and what tells them. */
export function createEditorSignals(state: EditorState) {
  const events = createNanoEvents<EditorEvents>()
  const edits = new Set<symbol>()

  const emitEditorEvent = <Name extends EditorEventName>(
    event: Name,
    ...news: Parameters<EditorEvents[Name]>
  ): void => events.emit(event, ...news)

  function announceDrawing(kind: 'render' | 'repaint') {
    const { renderVersion, sceneVersion } = state
    emitNavigationTrace('render:requested', { kind, renderVersion, sceneVersion })
    emitEditorEvent(`${kind}:requested`, { renderVersion, sceneVersion })
  }

  /** The document changed: it is drawn, saved and shown again. */
  function requestRender() {
    state.renderVersion += 1
    state.sceneVersion += 1
    state.canvasVersion += 1
    announceDrawing('render')
  }

  /** Only what is drawn over the document changed. */
  function requestRepaint() {
    state.renderVersion += 1
    announceDrawing('repaint')
  }

  return {
    emitEditorEvent,
    /** Calls `listener` each time, until what it returns is called. */
    onEditorEvent: <Name extends EditorEventName>(event: Name, listener: EditorEvents[Name]) =>
      events.on(event, listener),
    requestRender,
    requestRepaint,
    /** The document changed in a way the canvas does not draw: only views and saving follow. */
    requestRefresh: () => {
      state.sceneVersion += 1
    },

    /** Marks a drag or another live edit as under way, whatever the history batches do. */
    beginInteractiveEdit: () => {
      const edit = Symbol('interactive-edit')
      edits.add(edit)
      requestRepaint()
      return () => {
        if (edits.delete(edit)) requestRepaint()
      }
    },
    isInteractiveEditing: () => edits.size > 0,
    forgetInteractiveEdits: () => edits.clear(),

    setNavigationPhase: (phase: NavigationPhase, inputAt = 0) => {
      const previous = { ...state.navigation }
      const startsMoving = MOVING.has(phase) && !MOVING.has(previous.phase)
      const generation = previous.generation + (startsMoving ? 1 : 0)
      const lastInputAt = inputAt || previous.lastInputAt
      state.navigation = { phase, generation, lastInputAt }
      const isSame =
        phase === previous.phase &&
        generation === previous.generation &&
        lastInputAt === previous.lastInputAt
      if (isSame) return
      const detail = { phase, previousPhase: previous.phase, generation, lastInputAt }
      emitNavigationTrace('navigation:phase', detail)
      emitEditorEvent('navigation:changed', state.navigation, previous)
    },

    setSelectedIds: (ids: Set<string>) => {
      const previous = [...state.selectedIds]
      const selected = [...ids]
      state.selectedIds = ids
      if (selected.length === 0) state.measurementMode = 'off'
      if (!sameItems(previous, selected)) emitEditorEvent('selection:changed', selected, previous)
    },

    setActiveTool: (tool: EditorState['activeTool']) => {
      const previous = state.activeTool
      state.activeTool = tool
      if (tool !== 'SELECT') state.measurementMode = 'off'
      if (tool !== previous) emitEditorEvent('tool:changed', tool, previous)
    }
  }
}

type AllSignals = ReturnType<typeof createEditorSignals>

/** What commands tell the editor with. Whether an edit is under way is for the editor to know. */
export type EditorSignals = Omit<AllSignals, 'isInteractiveEditing' | 'forgetInteractiveEdits'>
