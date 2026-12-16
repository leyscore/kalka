import { tv } from 'tailwind-variants'

/** A tweak slider row: its name, a slider that rests at the design's own value, and the value. */
export const tweakSlider = tv({
  slots: {
    root: 'flex h-7 items-center gap-2',
    label: 'w-[76px] shrink-0 truncate text-[11px] text-muted',
    slider: 'relative flex h-4 min-w-0 flex-1 touch-none items-center select-none',
    track: 'relative h-1 grow rounded-full bg-hover',
    // The range runs from the design's own value to the slider, so a change reads at a glance.
    range: 'absolute inset-y-0 rounded-full bg-accent',
    origin: 'pointer-events-none absolute top-1/2 h-2 w-px -translate-1/2 bg-muted/60',
    thumb:
      'block size-3 cursor-grab rounded-full border border-border bg-white shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-panel-focus active:cursor-grabbing',
    value: 'w-10 shrink-0 text-right font-mono text-[11px] tabular-nums'
  },
  variants: {
    changed: {
      true: { value: 'text-surface' },
      false: { value: 'text-muted' }
    },
    hue: {
      // The accent slider shows the hues it turns through instead of a range.
      true: { track: 'h-1.5', range: 'hidden' }
    }
  },
  defaultVariants: { changed: false }
})

/** Saved presets as chips under the sliders. */
export const tweakPresets = tv({
  slots: {
    root: 'mt-2 flex flex-wrap items-center gap-1',
    label: 'mr-1 text-[11px] text-muted',
    chip: 'inline-flex h-6 max-w-full items-center gap-1 truncate rounded-full bg-hover px-2.5 text-[11px] text-surface outline-none hover:bg-active focus-visible:ring-2 focus-visible:ring-panel-focus data-[active=true]:bg-accent data-[active=true]:text-white',
    add: 'inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] text-muted outline-none hover:bg-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-panel-focus',
    input:
      'h-6 w-28 rounded-full bg-input px-2.5 text-[11px] text-surface outline-none ring-2 ring-panel-focus'
  }
})
