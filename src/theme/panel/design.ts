import { tv } from 'tailwind-variants'

/** The Design panel: one scrolling column, and the export that viewers get under it. */
export const designPanel = tv({
  slots: {
    column: 'scrollbar-thin flex-1 overflow-x-hidden overflow-y-auto pb-4',
    viewerExport: 'scrollbar-thin max-h-1/2 shrink-0 overflow-y-auto border-t border-border pb-2',
    glyph: 'size-3.5'
  }
})
