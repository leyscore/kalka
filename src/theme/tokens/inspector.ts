/** What edits the selected token, several of them, or the collection: sections of fields. */
export default {
  slots: {
    root: 'flex shrink-0 flex-col gap-4 overflow-y-auto p-4',
    section: 'flex flex-col gap-2',
    heading: 'text-[11px] font-semibold text-muted',
    /** A heading or a field with a button at its end. */
    headingRow: 'flex items-center justify-between',
    fieldRow: 'flex items-center gap-1',
    field: 'flex flex-col gap-1',
    label: 'text-[11px] text-muted',
    hint: 'text-[10px] text-muted',
    problem: 'text-[10px] text-error',
    check: 'flex items-center gap-2 text-xs text-surface',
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
      side: { root: 'w-64 border-l border-border @6xl/tokens:w-72' },
      full: { root: 'min-h-0 w-full flex-1' }
    }
  },
  defaultVariants: { layout: 'side' as const }
}

/** Where an inspector is drawn: beside the list, or in its place. */
export type InspectorLayout = 'side' | 'full'
