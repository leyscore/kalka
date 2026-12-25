/** A checkbox with its words beside it, clicked together. */
export const checkRow = 'flex cursor-pointer items-center gap-2 py-1 text-xs text-surface'

/** A square box that fills with the accent once ticked, or half ticked for a mixed selection. */
export default {
  slots: {
    box: 'flex size-4 shrink-0 items-center justify-center rounded border border-surface/25 bg-panel-field text-white outline-none transition-colors hover:border-accent/60 data-[state=checked]:border-accent data-[state=checked]:bg-accent data-[state=indeterminate]:border-accent data-[state=indeterminate]:bg-accent focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50',
    mark: 'flex items-center justify-center',
    glyph: 'size-3'
  }
}
