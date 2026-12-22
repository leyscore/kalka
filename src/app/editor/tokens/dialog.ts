import type { EditorStore } from '@/app/editor/active-store'

/** Shows the document's variables: over the whole editor on a desktop, in a dialog elsewhere. */
export function openVariablesDialog({ state }: EditorStore): void {
  state.variablesOpen = true
}

/** The rail's button: shows the variables, or gives the canvas back. */
export function toggleVariablesPage({ state }: EditorStore): void {
  state.variablesOpen = !state.variablesOpen
}
