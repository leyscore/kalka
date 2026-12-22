/** What edits the selected token, several of them, or the collection: sections of fields. */
export default {
  slots: {
    root: 'flex shrink-0 flex-col gap-5 overflow-y-auto p-4',
    /** What is edited, and the way out of it. */
    title: 'flex items-center gap-2',
    titleIcon: 'size-4 shrink-0 text-muted',
    titleName: 'm-0 min-w-0 flex-1 truncate text-sm font-semibold text-surface',
    section: 'flex flex-col gap-2',
    heading: 'text-xs font-semibold text-surface',
    /** A heading or a field with a button at its end. */
    headingRow: 'flex items-center justify-between',
    fieldRow: 'flex items-center gap-1',
    field: 'flex flex-col gap-1',
    label: 'text-[11px] text-muted',
    hint: 'text-[10px] text-muted',
    problem: 'text-[10px] text-error',
    check: 'flex items-center gap-2 text-xs text-surface',
    /** What a fold holds, under its line. */
    folded: 'flex flex-col gap-3 pt-2',
    /** The `--` a CSS name always starts with, fixed inside its field. */
    prefix: 'font-mono text-xs text-muted',
    /** A value's control, which takes the room its variable button leaves. */
    valueRow: 'flex items-center gap-1 [&>*:first-child]:min-w-0 [&>*:first-child]:flex-1',
    alias: 'flex min-w-0 items-center gap-1.5',
    mode: 'flex flex-col gap-1.5 border-b border-border pb-3 last:border-b-0 last:pb-0',
    /** The CSS a mode is written under, wrapped so that it always reads in full. */
    modeCSS: 'font-mono text-[11px] break-all text-muted'
  },
  variants: {
    /** `full` is the inspector behind the back button of a compact panel. */
    layout: {
      side: { root: 'w-72 border-l border-hairline bg-panel' },
      full: { root: 'min-h-0 w-full flex-1' }
    }
  },
  defaultVariants: { layout: 'side' as const }
}

/** Where an inspector is drawn: beside the list, or in its place. */
export type InspectorLayout = 'side' | 'full'
