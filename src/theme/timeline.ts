import { tv } from 'tailwind-variants'

import { parts } from '@/theme/parts'
import { centered, clipped, column, fills, focusRing, labelText, row } from '@/theme/vocabulary'

/**
 * The timeline under the canvas: a row for each layer that moves, its name on the left and when it
 * moves on the right, and under the selected one a row for each property with its keys.
 * `--timeline-names` is the width of the left column, which the ruler and the rows share.
 */
export const timeline = tv(
  parts(
    {
      root: {
        base: [
          column,
          'relative h-74 max-h-1/2 shrink-0 overflow-hidden bg-panel text-xs text-surface select-none [--timeline-names:15rem]'
        ],
        on: {
          floating: {
            true: 'absolute right-(--toolbar-inset-right) bottom-(--island-foot) left-(--toolbar-inset-left) z-20 rounded-xl border border-glass-strong-border shadow-(--toolbar-shadow) motion-safe:animate-in motion-safe:duration-150 motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2',
            false: 'border-t border-hairline'
          }
        }
      },
      header: [row, 'h-10 shrink-0 gap-1 border-b border-hairline px-2'],
      frame: [clipped, 'ml-1 max-w-48 text-muted'],
      clock: 'ml-1 font-mono text-2xs tabular-nums',
      clockEnd: 'text-muted',
      tools: [row, 'ml-auto gap-1'],
      easing: 'w-36',
      body: 'relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto',
      empty: [centered, labelText, 'h-full px-6 text-center text-balance text-muted'],
      line: 'grid grid-cols-[var(--timeline-names)_minmax(0,1fr)]',
      ruler: 'sticky top-0 z-10 h-6 border-b border-hairline bg-panel',
      corner: 'border-r border-hairline',
      // The keys at both ends stay whole: what is in a lane is placed in its inner box.
      lane: 'relative border-r-12 border-l-12 border-transparent',
      ticks: 'relative cursor-ew-resize border-r-12 border-l-12 border-transparent touch-none',
      tick: 'pointer-events-none absolute bottom-0 h-1.5 border-l border-border',
      tickLabel: 'absolute bottom-1.5 -translate-x-1/2 font-mono text-3xs text-muted tabular-nums',
      playhead:
        'pointer-events-none absolute inset-y-0 z-20 w-px bg-accent before:absolute before:top-0 before:-left-1 before:h-3 before:w-[9px] before:rounded-b-[4px] before:bg-accent',
      playheadLane:
        'pointer-events-none absolute inset-y-0 right-3 left-[calc(var(--timeline-names)+12px)]',
      layer: 'group/layer h-8 data-selected:bg-accent/10',
      name: [
        row,
        clipped,
        focusRing,
        'cursor-pointer gap-1.5 border-r border-hairline px-3 text-left text-muted hover:text-surface group-data-selected/layer:font-medium group-data-selected/layer:text-surface focus-visible:ring-inset'
      ],
      nameText: clipped,
      bar: [
        row,
        focusRing,
        'absolute inset-y-1.5 min-w-2 cursor-grab touch-none rounded-[5px] bg-accent/25 px-2 text-3xs text-surface hover:bg-accent/35 active:cursor-grabbing'
      ],
      barLabel: 'truncate',
      barEnd: 'absolute inset-y-0 right-0 w-2 cursor-ew-resize rounded-r-[5px] hover:bg-accent/60',
      property: 'h-8',
      setting: [row, 'gap-1.5 border-r border-hairline pr-2 pl-3'],
      settingName: [fills, 'truncate text-2xs text-muted'],
      number: 'w-16',
      span: 'absolute top-1/2 h-px bg-accent/50',
      key: [
        focusRing,
        'absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-grab touch-none rounded-[2px] border border-accent bg-panel hover:scale-125 focus-visible:ring-2 active:cursor-grabbing data-selected:bg-accent'
      ],
      hint: [labelText, 'px-3 py-2 text-muted']
    },
    { floating: false }
  )
)

/** The dialog that makes a video of a frame. */
export const videoDialog = tv({
  slots: {
    fields: 'grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-xs',
    label: 'text-muted',
    note: 'pt-3 text-2xs text-muted'
  }
})
