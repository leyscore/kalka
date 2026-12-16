import { tv } from 'tailwind-variants'

/**
 * A tweak as one pill bar that fills up to its value, as the K of Kalka fills with blue: the name
 * and the value sit inside it, a tick marks the design's own value, and the fill turns blue once the
 * tweak moves, so a changed tweak reads at a glance. Dragging anywhere on the bar sets it.
 */
export const tweakSlider = tv({
  slots: {
    root: 'group/tweak',
    slider:
      'relative flex h-7 w-full cursor-ew-resize touch-none items-center overflow-hidden rounded-full bg-hover select-none transition-colors hover:bg-active',
    track: 'absolute inset-0',
    // The fill: Kalka's liquid blue, light enough for the name to stay readable on it.
    range: 'absolute inset-y-0 left-0 border-r-2 transition-colors',
    origin: 'pointer-events-none absolute inset-y-2 w-px -translate-x-1/2 bg-surface/35',
    thumb:
      'block h-7 w-2 rounded-full opacity-0 outline-none focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-panel-focus',
    label: 'pointer-events-none relative z-[1] truncate pl-3 text-[11px] font-medium text-surface',
    value:
      'pointer-events-none relative z-[1] ml-auto shrink-0 pr-3 font-mono text-[11px] tabular-nums'
  },
  variants: {
    changed: {
      true: { range: 'border-[#7FA2F5] bg-accent/45', value: 'text-surface' },
      false: { range: 'border-surface/25 bg-surface/6', value: 'text-muted' }
    },
    hue: {
      // The accent shows the hues it turns through, softly, under its name.
      true: {
        track: 'opacity-60',
        label: '[text-shadow:0_1px_2px_rgb(0_0_0/0.45)]',
        value: '[text-shadow:0_1px_2px_rgb(0_0_0/0.45)]',
        range: 'hidden',
        thumb: 'h-5 w-1 bg-white opacity-100 shadow-[0_0_0_1px_rgb(18_18_20/0.3)]'
      }
    }
  },
  defaultVariants: { changed: false }
})

/**
 * A tweak that picks rather than slides, in the same pill bar as the sliders: its name on the
 * left and what it offers on the right, swatches, a switch or the current choice.
 */
export const tweakPicker = tv({
  slots: {
    root: 'flex h-7 w-full items-center gap-2 rounded-full bg-hover pr-1.5 pl-3 transition-colors hover:bg-active',
    label: 'min-w-0 flex-1 truncate text-left text-[11px] font-medium text-surface',
    swatches: 'flex shrink-0 items-center gap-[3px]',
    swatch:
      'relative size-3.5 shrink-0 rounded-full shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12)] outline-none transition-transform hover:scale-115 focus-visible:ring-2 focus-visible:ring-panel-focus data-[active=true]:shadow-[0_0_0_1.5px_var(--color-panel),0_0_0_3px_var(--color-surface)]',
    switch:
      'relative h-4 w-7 shrink-0 rounded-full bg-surface/20 transition-colors data-[on=true]:bg-linear-to-b data-[on=true]:from-[#4b74f0] data-[on=true]:to-[#2448c4]',
    knob: 'absolute top-0.5 left-0.5 size-3 rounded-full bg-white shadow-sm transition-transform data-[on=true]:translate-x-3',
    choice:
      'flex max-w-[60%] shrink-0 items-center gap-1 truncate rounded-full px-1.5 text-[11px] text-muted',
    option: 'text-[13px]'
  },
  variants: {
    changed: {
      true: { choice: 'text-surface' }
    }
  }
})

/** Saved presets as chips under the sliders; the one in use is filled in Kalka's blue. */
export const tweakPresets = tv({
  slots: {
    root: 'mt-3 flex flex-wrap items-center gap-1',
    label: 'mr-1 text-[11px] text-muted',
    chip: 'inline-flex h-6 max-w-full items-center gap-1 truncate rounded-full bg-hover px-2.5 text-[11px] text-surface outline-none hover:bg-active focus-visible:ring-2 focus-visible:ring-panel-focus data-[active=true]:bg-linear-to-b data-[active=true]:from-[#4b74f0] data-[active=true]:to-[#2448c4] data-[active=true]:text-white data-[active=true]:shadow-[inset_0_1px_0_rgb(255_255_255/0.35)]',
    add: 'inline-flex h-6 items-center gap-1 rounded-full bg-hover px-2.5 text-[11px] font-medium text-surface outline-none transition-colors hover:bg-active focus-visible:ring-2 focus-visible:ring-panel-focus',
    input:
      'h-6 w-28 rounded-full bg-input px-2.5 text-[11px] text-surface outline-none ring-2 ring-panel-focus'
  }
})
