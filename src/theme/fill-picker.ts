import { tv } from 'tailwind-variants'

/** The paint picker's popover: its swatch, the kinds of paint and the image or video it holds. */
export const fillPicker = tv({
  slots: {
    trigger: 'size-4 shrink-0 cursor-pointer rounded-sm border-0 bg-transparent p-0',
    swatch: 'size-full',
    swatchColor: 'pointer-events-none absolute inset-0',
    kinds: 'mb-2 flex items-center gap-0.5',
    settings: 'ml-auto flex items-center',
    kind: [
      'flex size-6 cursor-pointer items-center justify-center rounded border-none p-0 text-muted',
      'transition-colors outline-none hover:bg-hover hover:text-surface',
      'focus-visible:ring-1 focus-visible:ring-panel-focus',
      'data-active:bg-hover data-active:text-surface'
    ],
    hint: 'px-1 py-0.5 text-2xs text-muted',
    media: 'space-y-2',
    preview: 'flex h-24 items-center justify-center overflow-hidden rounded border border-border',
    previewImage: 'max-h-full max-w-full object-contain',
    choose: 'w-full',
    adjustments: 'flex flex-col gap-1',
    heading: 'flex items-center justify-between',
    headingText: 'text-2xs text-muted',
    playback: 'flex flex-col gap-0.5',
    option: 'flex cursor-pointer items-center gap-2 py-0.5 text-2xs text-surface'
  }
})

/** The gradient editor: the bar with its stops, then one line for each stop. */
export const gradientEditor = tv({
  slots: {
    shape: 'mb-2 w-28',
    bar: 'relative mb-2 h-6 rounded',
    setting: 'mb-1.5 flex items-center gap-2',
    settingLabel: 'min-w-0 flex-1 truncate text-2xs text-muted',
    choice: 'w-28',
    share: 'w-14',
    barStop: [
      'absolute top-1/2 size-3.5 -translate-1/2 cursor-grab rounded-sm border-2 border-white/60',
      'shadow-sm outline-none focus-visible:ring-1 focus-visible:ring-panel-focus',
      'data-selected:border-white data-dragging:cursor-grabbing'
    ],
    stops: 'mb-2',
    stopsHeader: 'mb-1 flex items-center justify-between',
    stopsLabel: 'text-2xs text-muted',
    stop: 'flex items-center gap-1 py-0.5 data-selected:rounded data-selected:bg-hover/50',
    position: 'w-11',
    swatch: 'size-4 shrink-0 cursor-pointer rounded border border-border p-0',
    hex: [
      'min-w-0 flex-1 rounded border border-border bg-input px-1 py-0.5 font-mono text-2xs',
      'text-surface'
    ],
    opacity: 'w-9'
  }
})
