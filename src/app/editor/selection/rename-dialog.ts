import type { EditorStore } from '@/app/editor/active-store'

/** One selected layer is renamed in place, several in the Rename dialog. */
export function requestRenameSelection({ state }: EditorStore): void {
  const [first] = state.selectedIds
  if (state.selectedIds.size > 1) state.renameSelectionOpen = true
  else if (first) state.renameNodeId = first
}
