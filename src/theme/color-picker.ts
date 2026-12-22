import { tv } from 'tailwind-variants'

import { CHECKERBOARD_BACKGROUND } from '@/theme/paint/checkerboard'

/** The color picker's panel: the area, the format row, the channels' numbers and a hint. */
export const colorPickerPanel = tv({
  slots: {
    root: 'flex flex-col gap-2',
    area: 'relative h-35 w-full cursor-crosshair overflow-hidden rounded',
    areaThumb:
      'pointer-events-none absolute size-2.5 -translate-1/2 rounded-full border-2 border-white shadow-sm',
    formats: 'flex items-center gap-1',
    formatSelect: 'w-19 shrink-0',
    // One box of three cells; the gaps let its border color through as dividers.
    channels:
      'grid min-w-0 flex-1 grid-cols-3 gap-px overflow-hidden rounded border border-border bg-border',
    channel: 'min-w-0 bg-input px-1 py-1 text-center text-xs text-surface outline-none',
    hex: 'min-w-0 flex-1 rounded bg-input px-2 py-1 font-mono text-xs text-surface uppercase outline-none',
    hint: 'text-3xs leading-4 text-muted',
    gamut: 'flex items-start justify-between gap-2 text-3xs text-muted',
    gamutHint: 'min-w-0 flex-1 leading-4 break-words',
    gamutSpace: 'shrink-0 rounded border border-border px-1 py-0.5 uppercase',
    clipped: 'text-3xs leading-4 text-[var(--color-warning-text)]'
  }
})

/** The hex field of a color row: a box to type in, or the text alone where it cannot change. */
export const colorField = tv({
  slots: {
    row: 'flex items-center gap-1.5',
    input: 'min-w-0 flex-1 border-none bg-transparent font-mono text-xs text-surface outline-none',
    text: 'min-w-0 flex-1 truncate font-mono text-xs text-muted'
  }
})

/** One channel on a line: its name, a slider whose track shows the colors, and its number. */
export const colorSlider = tv({
  slots: {
    row: 'flex items-center gap-2',
    name: 'w-7 shrink-0 text-3xs font-medium text-muted',
    slider: 'relative flex h-3 flex-1 touch-none items-center rounded-md select-none',
    track: 'absolute inset-0 overflow-hidden rounded-md',
    thumb: [
      'block size-3.5 rounded-full border-2 border-white shadow-sm outline-none',
      'ring-offset-1 focus-visible:ring-2 focus-visible:ring-primary'
    ],
    number: 'w-14 flex-none shrink-0'
  },
  variants: {
    transparency: { true: { slider: CHECKERBOARD_BACKGROUND } }
  }
})
