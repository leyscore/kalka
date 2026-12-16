import { tv } from 'tailwind-variants'

/** The Prototype tab's Animation section: preset tiles that play themselves, then sliders. */
export const animationSection = tv({
  slots: {
    grid: 'grid grid-cols-3 gap-1',
    tile: 'flex cursor-pointer flex-col items-center gap-1 rounded-md bg-input px-1 pt-2 pb-1 text-[10px] text-muted outline-none transition-colors hover:bg-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-panel-focus data-[state=on]:bg-accent/15 data-[state=on]:text-primary',
    stage: 'flex h-7 w-12 items-center justify-center gap-0.5 overflow-hidden rounded-sm',
    shape: 'size-4 rounded-[3px] bg-current opacity-70',
    bar: 'h-4 w-2 rounded-[2px] bg-current opacity-70',
    label: 'w-full truncate text-center',
    row: 'flex h-6 items-center gap-2',
    rowLabel: 'w-[72px] shrink-0 truncate text-[11px] text-muted',
    slider: 'relative flex h-4 min-w-0 flex-1 touch-none items-center select-none',
    track: 'relative h-1 grow rounded-full bg-hover',
    range: 'absolute inset-y-0 left-0 rounded-full bg-accent',
    thumb:
      'block size-3 cursor-grab rounded-full border border-border bg-white shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-panel-focus active:cursor-grabbing',
    value: 'w-12 shrink-0 text-right font-mono text-[11px] text-surface tabular-nums',
    hint: 'pt-1 text-[11px] text-muted'
  }
})
