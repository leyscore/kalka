import { isUnknownRecord, type AutomationTarget } from '@/app/automation/bridge/target'
import { isAutomationUndoLabel } from '@/app/automation/execution/editor'
import {
  listAutomationSettings,
  readAutomationSettings,
  updateAutomationSettings
} from '@/app/settings/automation'
import { switchTab } from '@/app/tabs'

/** Brings a document to the front, on the target's page. */
export async function activateDocument({ store, documentId, pageId }: AutomationTarget) {
  switchTab(documentId)
  if (pageId !== store.state.currentPageId) await store.switchPage(pageId)
  return { activated: true }
}

type Direction = 'undo' | 'redo'

/** The change on top of a document's history in one direction, and how to take that step. */
function nextStep(store: AutomationTarget['store'], direction: Direction) {
  const { canUndo, canRedo, undoLabel, redoLabel } = store.undo
  return direction === 'undo'
    ? { ready: canUndo, label: undoLabel, what: 'last change', take: store.undoAction }
    : { ready: canRedo, label: redoLabel, what: 'last undone change', take: store.redoAction }
}

/**
 * Takes one step through the history. People in the editor share it, so a client steps only over
 * changes that clients made, and only while they are on top.
 */
const step =
  (direction: Direction) =>
  ({ store }: AutomationTarget) => {
    if (store.state.nodeEditState) {
      throw new Error('The document is in vector edit mode; finish editing in the app first')
    }
    const { ready, label, what, take } = nextStep(store, direction)
    if (!ready) return { applied: false, label: null }
    if (isAutomationUndoLabel(label)) {
      take()
      return { applied: true, label }
    }
    const change = label ? `${what} ("${label}")` : what
    const reason = 'was made in the editor, not through automation'
    throw new Error(`The ${change} ${reason}; ${direction} it there`)
  }

export const undo = step('undo')
export const redo = step('redo')

export const readSettings = () => ({ settings: readAutomationSettings() })
export const settingsCatalog = () => ({ settings: listAutomationSettings() })

/** Changes the settings `args` holds and gives them all as they are then. */
export const writeSettings = (args: unknown) => {
  const { settings = {} } = isUnknownRecord(args) ? args : {}
  return { settings: updateAutomationSettings(settings ?? {}) }
}
