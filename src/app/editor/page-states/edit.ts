import { editPageCode } from '@kalka/core/tools'
import {
  mayShowAtRest,
  removeState,
  setStateValue,
  type HTMLEditRefusal,
  type HTMLSource,
  type NewHTMLState,
  type PageElement,
  type StateCase
} from '@kalka/scene-graph'

import { executeWithDocumentUndo, runAgentMutation } from '@/app/automation/execution/editor'
import type { EditorStore } from '@/app/editor/active-store'

/** A state of an element in its page's code, by its `stateKey`. */
export interface EditedState extends StateCase {
  key: string
}

/** Changes the page's code as one undo step; false when the page refuses it. */
export function editPage(
  store: EditorStore,
  { artboard }: PageElement,
  label: string,
  change: (source: HTMLSource) => HTMLEditRefusal | undefined,
  isUnseen: (width: number) => boolean
): Promise<boolean> {
  const pageId = store.state.currentPageId
  const run = () =>
    runAgentMutation(store, pageId, () =>
      editPageCode(store.graph, artboard.id, (source, { width }) => ({
        refused: change(source) !== undefined,
        unseen: isUnseen(width)
      }))
    )
  const selected = new Set(store.state.selectedIds)
  return executeWithDocumentUndo(store, pageId, label, run, undefined, selected)
}

/** Sets a property an element has in a state, or takes it away for null. */
export function setPageStateValue(
  store: EditorStore,
  target: PageElement,
  state: EditedState,
  name: string,
  value: string | null
): Promise<boolean> {
  return editPage(
    store,
    target,
    'Change state',
    (source) => setStateValue(source, target.element, state.key, name, value),
    (width) => !mayShowAtRest(state, width)
  )
}

export function removePageState(
  store: EditorStore,
  target: PageElement,
  state: EditedState
): Promise<boolean> {
  return editPage(
    store,
    target,
    'Remove state',
    (source) => removeState(source, target.element, state.key),
    (width) => !mayShowAtRest(state, width)
  )
}

/** Gives an element a state it has no rule for yet, with its first property. */
export function addPageState(
  store: EditorStore,
  target: PageElement,
  when: NewHTMLState,
  name: string,
  value: string
): Promise<boolean> {
  return editPage(
    store,
    target,
    'Add state',
    (source) => source.edit({ op: 'add-state', id: target.element, ...when, name, value }),
    // The element may be given a class to be named by, which its layer then has too.
    () => false
  )
}
