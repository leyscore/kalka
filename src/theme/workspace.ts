import { tv } from 'tailwind-variants'

/** The canvas and what stands on it, wherever the workspace puts it. */
export const canvasStage = tv({
  slots: {
    // A container, so the toolbar can shorten its agent field when the canvas is narrow.
    root: '@container/canvas relative flex min-h-0 min-w-0 flex-1',
    notices:
      'pointer-events-none absolute inset-x-3 top-3 z-30 flex justify-center data-[toolbar-edge=top]:top-[76px]',
    column: 'pointer-events-auto flex w-80 max-w-full flex-col items-center gap-2'
  },
  variants: {
    // The top bar's islands lie over the canvas, so everything at its top comes under them.
    islands: { true: { notices: 'top-16 data-[toolbar-edge=top]:top-[124px]' } }
  }
})

/**
 * The desktop editor around its docked panels: the rail, the panels and the canvas are parts of one
 * rounded sheet, told apart by thin lines.
 */
export const dockedWorkspace = tv({
  slots: {
    root: [
      'flex flex-1 flex-col gap-2 overflow-hidden px-2 pb-2',
      '[--color-glass-border:transparent] [--color-glass:var(--color-panel)]'
    ],
    // The banners bring their own margins, so this gives back the workspace's padding and gap.
    banners: '-mx-2 -mt-2 flex flex-col',
    body: 'flex min-h-0 flex-1 overflow-hidden rounded-xl border border-hairline bg-panel',
    area: 'relative flex min-w-0 flex-1',
    columns: 'min-w-0 flex-1 overflow-hidden',
    rail: 'border-r border-hairline',
    // A whole number of pixels, not the splitter's share of the row, so the canvas starts and
    // ends on a pixel too: between two, a press lands one pixel off.
    panel: 'flex shrink-0! grow-0! basis-[round(calc(var(--panel-size)*1%),1px)]! overflow-hidden',
    line: 'bg-hairline',
    // The timeline docks under the canvas.
    canvas: 'flex flex-col overflow-hidden'
  }
})
