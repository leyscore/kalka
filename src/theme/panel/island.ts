import { tv } from 'tailwind-variants'

/** Island geometry over the full-screen canvas, in CSS pixels, shared with the toolbar's insets. */
export const ISLAND_GAP = 8
export const ISLAND_TOP = 56
export const ISLAND_RAIL_WIDTH = 44
export const ISLAND_LEFT_WIDTH = 280
export const ISLAND_RIGHT_WIDTH = 272

/**
 * The full-screen canvas with the editor in islands over it: the rail down the left edge, the
 * left panel as a card beside it, and the properties as a card on the right while they show.
 */
export const islandLayout = tv({
  slots: {
    root: 'relative flex flex-1 overflow-hidden',
    rail: 'absolute bottom-2 left-2 z-20 flex rounded-xl border border-glass-strong-border bg-glass-strong shadow-(--toolbar-shadow) backdrop-blur-[24px] top-(--island-top)',
    card: [
      'absolute bottom-2 z-20 flex flex-col overflow-hidden rounded-xl border border-glass-strong-border bg-panel shadow-(--toolbar-shadow) top-(--island-top)',
      'motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150',
      'data-[side=left]:left-(--island-left) data-[side=left]:w-(--island-left-width) data-[side=left]:motion-safe:slide-in-from-left-2',
      'data-[side=right]:right-2 data-[side=right]:w-(--island-right-width) data-[side=right]:motion-safe:slide-in-from-right-2'
    ],
    banners:
      'pointer-events-none absolute inset-x-0 z-30 flex flex-col items-center top-(--island-top) [&>*]:pointer-events-auto'
  }
})
