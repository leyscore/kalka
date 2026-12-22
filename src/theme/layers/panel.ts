import { tv } from 'tailwind-variants'

/** Fades a panel in. One kept while hidden fades again each time it leaves `display: none`. */
const appear = 'fade-in-0 duration-150 motion-safe:animate-in'

/** The panel on the left of the canvas, whichever of its views it shows. */
export const leftPanel = tv({
  slots: {
    root: 'flex min-w-0 flex-1 overflow-hidden [contain:paint_layout_style]',
    column: 'flex min-w-0 flex-1 flex-col overflow-hidden',
    view: appear,
    kept: `flex min-h-0 flex-1 flex-col ${appear}`
  }
})

/** The document's pages over the layers of the current one, with a line to drag between them. */
export const filePanel = tv({
  slots: {
    root: 'flex-1 overflow-hidden',
    part: 'flex flex-col overflow-hidden',
    header: 'flex shrink-0 items-center justify-between pt-2 pr-2.5 pb-1 pl-4',
    title: 'text-xs font-semibold text-surface',
    find: 'size-3.5'
  }
})
