import type { usePanelMessages } from '@kalka/vue'

import type { GuideAlignment, GuidePattern, GuideView } from '@/app/editor/layout/guides'

type PanelMessages = ReturnType<typeof usePanelMessages>['value']

export function patternChoices(panels: PanelMessages): { value: GuidePattern; label: string }[] {
  return [
    { value: 'GRID', label: panels.gridGrid },
    { value: 'COLUMNS', label: panels.gridColumns },
    { value: 'ROWS', label: panels.gridRows }
  ]
}

export function alignmentChoices(
  panels: PanelMessages,
  pattern: GuidePattern
): { value: GuideAlignment; label: string }[] {
  const rows = pattern === 'ROWS'
  return [
    { value: 'MIN', label: rows ? panels.gridAlignTop : panels.gridAlignLeft },
    { value: 'CENTER', label: panels.gridAlignCenter },
    { value: 'MAX', label: rows ? panels.gridAlignBottom : panels.gridAlignRight },
    { value: 'STRETCH', label: panels.gridAlignStretch }
  ]
}

function stripesLabel(panels: PanelMessages, { autoCount, count, pattern }: GuideView): string {
  const rows = pattern === 'ROWS'
  if (autoCount) return rows ? panels.gridRows : panels.gridColumns
  const params = { count: String(count) }
  return rows ? panels.gridSummaryRows(params) : panels.gridSummaryColumns(params)
}

/**
 * A guide in a few words, as Figma's: "Grid 10px", "5 columns", "3 rows (40px)", and
 * "Columns (40px)" for as many as fit.
 */
export function guideSummary(panels: PanelMessages, guide: GuideView): string {
  const size = String(guide.size)
  if (guide.pattern === 'GRID') return panels.gridSummaryGrid({ size })
  const summary = stripesLabel(panels, guide)
  return guide.alignment === 'STRETCH' ? summary : panels.gridSummaryFixed({ summary, size })
}
