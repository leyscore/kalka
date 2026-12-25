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
      layer: 'group/layer h-8 data-selected:bg-panel-field/60',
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
        'absolute inset-y-1.5 min-w-2 cursor-grab touch-none rounded-full bg-panel-field px-2.5 text-3xs text-muted transition-colors hover:bg-panel-field-hover hover:text-surface active:cursor-grabbing group-data-selected/layer:bg-accent group-data-selected/layer:text-white'
      ],
      barLabel: 'truncate',
      barEnd:
        'absolute inset-y-0 right-0 w-2.5 cursor-ew-resize rounded-r-full hover:bg-surface/20',
      property: 'group/property h-8',
      setting: [row, 'gap-1.5 border-r border-hairline pr-2 pl-3'],
      settingName: [fills, 'truncate text-2xs text-surface group-data-still/property:text-muted'],
      // The numbers read as text until someone goes for one.
      number:
        'w-16 bg-transparent group-data-still/property:text-muted group-hover/property:bg-panel-field',
      toggle:
        'group-data-still/property:opacity-0 group-hover/property:opacity-100 focus-visible:opacity-100',
      curve:
        'pointer-events-none absolute inset-0 size-full overflow-visible fill-none stroke-accent/70 stroke-[1.5]',
      key: [
        focusRing,
        'absolute size-2 -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-grab touch-none rounded-[2px] bg-accent ring-2 ring-panel transition-transform hover:scale-125 active:cursor-grabbing data-selected:scale-125 data-selected:bg-surface'
      ],
      hint: [labelText, 'px-3 py-2 text-muted']
    },
    { floating: false }
  )
)

/** The dialog that makes a video of a frame. */
export const videoDialog = tv({
  slots: {
    // The frame as it will play, on a quiet ground whatever its shape.
    stage: 'mb-4 flex h-52 items-center justify-center overflow-hidden rounded-lg bg-canvas p-4',
    film: 'max-h-full max-w-full rounded-sm shadow-lg',
    fields: 'grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-xs',
    label: 'text-muted',
    note: 'pt-3 text-2xs text-muted'
  }
})
