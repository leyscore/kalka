import { tv } from 'tailwind-variants'

import { floatingSurface } from '@/theme/overlay'

/**
 * The field that asks the agent on the canvas, under the selection or on a new document: the
 * text on top, then what it is about, who answers, the microphone and send. While it listens the
 * edge turns green and a live wave with a timer takes the place of what it is about.
 */
export const promptBarTheme = tv({
  slots: {
    root: [
      floatingSurface,
      'pointer-events-auto flex w-full flex-col gap-1 rounded-2xl p-1.5 transition-shadow duration-150',
      'data-[listening=true]:shadow-[0_0_0_1.5px_var(--color-success),var(--float-shadow)]'
    ],
    field:
      'block max-h-40 min-h-9 w-full resize-none overflow-y-auto bg-transparent px-2 pt-1.5 pb-0.5 text-sm leading-relaxed text-surface outline-none placeholder:text-muted',
    row: '@container flex min-w-0 items-center gap-1',
    context: 'flex min-w-0 flex-1 items-center gap-1 overflow-hidden',
    chip: 'inline-flex h-6 max-w-44 min-w-0 items-center gap-1 rounded-md bg-hover px-1.5 text-2xs font-medium text-surface',
    chipIcon: 'size-3 shrink-0 text-muted',
    chipLabel: 'truncate',
    listening: 'flex min-w-0 flex-1 items-center gap-2 px-1.5 text-success',
    wave: 'flex h-5 min-w-0 flex-1 items-center gap-[2px] overflow-hidden',
    waveBar:
      'w-[2px] shrink-0 rounded-full bg-current transition-[height] duration-75 motion-reduce:transition-none',
    idleBar:
      'h-3.5 w-[2px] shrink-0 origin-center rounded-full bg-current motion-safe:animate-dictate-wave',
    timer: 'shrink-0 text-2xs font-medium tabular-nums',
    notice:
      'flex min-w-0 items-center gap-1.5 px-2 pb-0.5 text-2xs text-muted data-[kind=problem]:text-surface',
    noticeIcon: 'size-3.5 shrink-0 text-link data-[kind=problem]:text-warning-text',
    noticeText: 'min-w-0 flex-1',
    actionIcon: 'size-3.5',
    dictate:
      'data-[dictation=listening]:bg-success/15 data-[dictation=listening]:text-success data-[dictation=preparing]:animate-pulse data-[dictation=transcribing]:animate-pulse data-[dictation=transcribing]:text-primary',
    send: 'size-7 rounded-lg bg-accent text-white hover:bg-accent/90 hover:text-white disabled:opacity-40',
    // Under the selection: a fixed width, placed by the layer.
    anchored:
      'absolute w-[min(26rem,calc(100%-1.5rem))] -translate-x-1/2 animate-in fade-in-0 slide-in-from-top-1 duration-150',
    // In the toolbar's place, over the full-screen canvas.
    canvas: [
      floatingSurface,
      'absolute bottom-(--toolbar-inset-bottom,18px) left-1/2 z-20 w-150 max-w-[calc(100%-1.5rem)] -translate-x-1/2 rounded-2xl',
      'motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-150'
    ],
    layer: 'pointer-events-none absolute inset-0 z-20 overflow-hidden',
    // On a new, empty document: centred on the canvas, and larger.
    start:
      'pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-5 px-6',
    startTitle: 'text-center text-2xl font-semibold text-surface',
    startBar: 'w-full max-w-2xl animate-in fade-in-0 zoom-in-95 duration-200',
    startBlank:
      'pointer-events-auto rounded-lg px-3 py-1.5 text-sm text-muted hover:bg-hover hover:text-surface'
  },
  variants: {
    /** On a new, empty document, where the field is all there is to look at. */
    large: {
      true: {
        root: 'gap-2 p-2.5',
        field: 'min-h-14 text-md',
        actionIcon: 'size-4',
        dictate: 'size-9',
        send: 'size-9'
      }
    }
  }
})

/** What is done most with the screen selected, just under it: the request on top, then actions. */
export const selectionBarTheme = tv({
  slots: {
    layer: 'pointer-events-none absolute inset-0 z-10 overflow-hidden',
    bar: [
      floatingSurface,
      'pointer-events-auto absolute flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-col rounded-2xl p-1',
      'motion-safe:animate-in motion-safe:duration-150 motion-safe:fade-in-0'
    ],
    request: 'group flex h-9 min-w-0 items-center gap-1 pr-1',
    ask: 'flex h-full min-w-0 flex-1 cursor-text items-center rounded-xl pl-2.5 text-left text-sm text-muted outline-none focus-visible:ring-1 focus-visible:ring-panel-focus',
    askText: 'min-w-0 flex-1 truncate',
    askIcon:
      'flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-accent text-white group-hover:bg-accent/90',
    actions:
      'flex flex-wrap items-center gap-0.5 data-[under=true]:mt-1 data-[under=true]:border-t data-[under=true]:border-hairline data-[under=true]:pt-1',
    choice: 'flex-col items-start justify-start gap-0 py-1.5',
    choiceName: 'font-medium',
    choiceHint: 'text-2xs text-muted',
    action:
      'flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap text-surface outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus disabled:cursor-default disabled:opacity-50 data-[state=open]:bg-hover',
    icon: 'size-3.5 shrink-0 text-label'
  }
})
