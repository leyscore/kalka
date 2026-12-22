import { tv } from 'tailwind-variants'

/** Island geometry over the full-screen canvas, in CSS pixels, shared with the toolbar's insets. */
export const ISLAND_GAP = 8
export const ISLAND_TOP = 56
/** What the row at the bottom takes: the agents and the tools, with the gap above them. */
export const ISLAND_FOOT = 64
export const ISLAND_RAIL_WIDTH = 44
export const ISLAND_LEFT_WIDTH = 280
export const ISLAND_CHAT_WIDTH = 340
export const ISLAND_RIGHT_WIDTH = 272

const surface = 'rounded-xl border border-glass-strong-border shadow-(--toolbar-shadow)'

/**
 * The full-screen canvas with the editor in islands over it, each no larger than what it holds:
 * the rail halfway down the left edge, the agents in the corner under it with their conversation
 * above them, the left panel as a card beside the rail, and the properties on the right while
 * they show.
 */
export const islandLayout = tv({
  slots: {
    root: '@container/islands relative flex flex-1 overflow-hidden',
    // The column keeps the rail clear of the bar and the agents, and lets clicks through.
    railColumn:
      'pointer-events-none absolute top-(--island-top) bottom-(--island-foot) left-2 z-20 flex flex-col justify-center',
    rail: [
      surface,
      'pointer-events-auto flex max-h-full overflow-y-auto bg-glass-strong backdrop-blur-[24px] [scrollbar-width:none]'
    ],
    agents: [surface, 'absolute bottom-2 left-2 z-20 h-12 bg-glass-strong backdrop-blur-[24px]'],
    chat: [
      surface,
      'absolute bottom-(--island-foot) left-(--island-left) z-20 flex w-(--island-chat-width) flex-col overflow-hidden bg-panel',
      'h-[min(40rem,calc(100%-var(--island-top)-var(--island-foot)))]',
      'motion-safe:animate-in motion-safe:duration-150 motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2'
    ],
    card: [
      surface,
      'absolute top-(--island-top) z-20 flex flex-col overflow-hidden bg-panel',
      'motion-safe:animate-in motion-safe:duration-150 motion-safe:fade-in-0',
      'data-[side=left]:left-(--island-left) data-[side=left]:h-[min(34rem,calc(100%-var(--island-top)-var(--island-foot)))] data-[side=left]:w-(--island-left-width) data-[side=left]:motion-safe:slide-in-from-left-2',
      'data-[side=right]:right-2 data-[side=right]:max-h-[calc(100%-var(--island-top)-var(--island-foot))] data-[side=right]:w-(--island-right-width) data-[side=right]:motion-safe:slide-in-from-right-2'
    ],
    banners:
      'pointer-events-none absolute inset-x-0 top-(--island-top) z-30 flex flex-col items-center [&>*]:pointer-events-auto'
  }
})
