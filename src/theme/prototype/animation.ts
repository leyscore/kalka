import { tv } from 'tailwind-variants'

/** The Prototype tab's Animation section: preset tiles that play themselves, then sliders. */
export const animationSection = tv({
  slots: {
    grid: 'grid grid-cols-3 gap-1',
    tile: 'flex cursor-pointer flex-col items-center gap-1 rounded-md bg-input px-0.5 pt-2 pb-1.5 text-3xs text-muted outline-none transition-colors hover:bg-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-panel-focus data-[state=on]:bg-accent/15 data-[state=on]:text-primary',
    stage:
      'relative flex h-7 w-12 items-center justify-center gap-0.5 overflow-hidden rounded-sm data-[preset=cascade]:flex-col data-[preset=marquee]:justify-start',
    shape: 'relative size-4 rounded-[3px] bg-current opacity-70',
    /** A list item in the cascade thumbnail. */
    item: 'h-1.5 w-8 rounded-[2px] bg-current opacity-70',
    /** The strip of the infinite scroll thumbnail, twice as wide as its stage, as the CSS is. */
    strip: 'flex w-24 shrink-0 gap-1 pl-1',
    chip: 'size-3 shrink-0 rounded-[2px] bg-current opacity-70',
    /** Where the shape comes from: larger and faint for Appear, lower for Slide in. */
    ghost:
      'absolute size-4 rounded-[3px] border border-current opacity-30 in-data-[preset=appear]:size-6 in-data-[preset=slide]:translate-y-2 in-data-[preset=zoom]:size-7 in-data-[preset=zoom]:border-dashed in-data-[preset=blur]:blur-[2px] in-data-[preset=rotate]:-rotate-12',
    /** The far layer behind the parallax thumbnail's shape. */
    backdrop: 'absolute inset-x-1.5 inset-y-1 rounded-[3px] bg-current opacity-20',
    label: 'w-full text-center leading-tight text-balance',
    row: 'flex min-h-7 items-center gap-2',
    rowLabel: 'w-[72px] shrink-0 truncate text-2xs text-muted',
    slider: 'relative flex h-4 min-w-0 flex-1 touch-none items-center select-none',
    track: 'relative h-1 grow rounded-full bg-hover',
    range: 'absolute inset-y-0 left-0 rounded-full bg-accent',
    thumb:
      'block size-3 cursor-grab rounded-full border border-border bg-white shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-panel-focus active:cursor-grabbing',
    value: 'w-12 shrink-0 text-right font-mono text-2xs text-surface tabular-nums',
    settings: 'mt-2 flex flex-col gap-1',
    commands: 'mt-2 flex items-center gap-2',
    timeline: 'mt-2 w-full',
    hint: 'pt-1 text-2xs text-muted'
  }
})
