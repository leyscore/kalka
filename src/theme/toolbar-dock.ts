import { tv } from 'tailwind-variants'

/**
 * The desktop toolbar on the edge of the canvas it was put on (`data-edge`), clear of the rulers
 * on the top and left edges or of the islands around a full-screen canvas (`--toolbar-inset-*`),
 * and the drop zones shown while it is dragged to another edge.
 */
// Classes stay whole strings, so Tailwind finds them: the vertical variants read Reka's
// `data-orientation` on the bar (`group/toolbar`).
export const toolbarDock = tv({
  slots: {
    root: [
      'absolute z-10 flex items-center',
      'data-[edge=bottom]:bottom-[var(--toolbar-inset-bottom,18px)] data-[edge=bottom]:left-1/2 data-[edge=bottom]:-translate-x-1/2',
      'data-[edge=top]:top-[var(--toolbar-inset-top,30px)] data-[edge=top]:left-1/2 data-[edge=top]:-translate-x-1/2',
      'data-[edge=left]:top-1/2 data-[edge=left]:left-[var(--toolbar-inset-left,30px)] data-[edge=left]:-translate-y-1/2',
      'data-[edge=right]:top-1/2 data-[edge=right]:right-[var(--toolbar-inset-right,18px)] data-[edge=right]:-translate-y-1/2',
      'data-dragging:z-40 data-dragging:transition-none',
      'motion-safe:transition-[top,left,right,bottom,translate] motion-safe:duration-200 motion-safe:ease-out'
    ],
    bar: 'group/toolbar flex items-center gap-0.5 rounded-xl border border-glass-strong-border bg-glass-strong p-[5px] shadow-(--toolbar-shadow) backdrop-blur-[24px] data-[orientation=vertical]:flex-col',
    grip: [
      'flex h-9 w-3.5 shrink-0 cursor-grab touch-none items-center justify-center rounded-md border-none bg-transparent text-faint outline-none hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus active:cursor-grabbing',
      'group-data-[orientation=vertical]/toolbar:h-3.5 group-data-[orientation=vertical]/toolbar:w-9'
    ],
    gripIcon: 'size-3 group-data-[orientation=vertical]/toolbar:rotate-90',
    separator:
      'mx-1 h-5 w-px shrink-0 bg-separator group-data-[orientation=vertical]/toolbar:mx-0 group-data-[orientation=vertical]/toolbar:my-1 group-data-[orientation=vertical]/toolbar:h-px group-data-[orientation=vertical]/toolbar:w-5',
    zones: 'pointer-events-none absolute inset-0 z-30',
    zone: [
      'absolute rounded-xl border-2 border-dashed border-accent/40 bg-accent/5 motion-safe:transition-colors motion-safe:duration-100',
      'data-hot:border-accent data-hot:bg-accent/15',
      'data-[edge=bottom]:inset-x-[20%] data-[edge=bottom]:bottom-3 data-[edge=bottom]:h-14',
      'data-[edge=top]:inset-x-[20%] data-[edge=top]:top-6 data-[edge=top]:h-14',
      'data-[edge=left]:inset-y-[18%] data-[edge=left]:left-6 data-[edge=left]:w-14',
      'data-[edge=right]:inset-y-[18%] data-[edge=right]:right-3 data-[edge=right]:w-14'
    ]
  }
})
