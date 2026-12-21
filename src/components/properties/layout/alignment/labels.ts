import type { usePanelMessages } from '@kalka/vue'

type PanelMessages = ReturnType<typeof usePanelMessages>['value']

/** The names of the nine places of an alignment control, row by row: "Align top, Align left". */
export function alignmentLabels(panels: PanelMessages): string[] {
  const columns = [panels.alignLeft, panels.alignCenterHorizontally, panels.alignRight]
  const rows = [panels.alignTop, panels.alignCenterVertically, panels.alignBottom]
  return rows.flatMap((row) => columns.map((column) => `${row}, ${column}`))
}
