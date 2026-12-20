import { tv } from 'tailwind-variants'

import { floatingSurface } from '@/theme/overlay'

/** The walkthrough brief: its bar above the toolbar while it records, then its review card. */
export const briefRecorder = tv({
  slots: {
    root: 'pointer-events-none absolute inset-x-3 bottom-[76px] z-20 flex justify-center',
    bar: `${floatingSurface} pointer-events-auto flex h-11 max-w-full items-center gap-2.5 py-1.5 pr-1.5 pl-3.5 text-xs animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none`,
    dot: 'size-2 shrink-0 rounded-full bg-error motion-safe:animate-pulse',
    time: 'shrink-0 font-medium tabular-nums',
    meter: 'flex h-4 shrink-0 items-center gap-[2px]',
    meterBar:
      'w-[3px] rounded-full bg-surface/70 transition-[height] duration-75 motion-reduce:transition-none',
    showing:
      'flex h-7 max-w-64 min-w-0 items-center gap-1.5 rounded-lg bg-surface/[0.07] px-2 text-[11px] text-muted data-[shown]:text-surface',
    showingText: 'truncate',
    count: 'shrink-0 text-[11px] text-muted tabular-nums',
    status: 'flex items-center gap-2 text-[11px] text-muted',
    spinner: 'size-3.5 shrink-0 animate-spin',
    card: `${floatingSurface} pointer-events-auto flex max-h-[min(70vh,560px)] w-[440px] max-w-full flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none`,
    cardHeader: 'flex flex-col gap-0.5 px-4 pt-3.5 pb-2.5',
    cardTitle: 'text-[13px] font-semibold',
    cardHint: 'text-[11px] text-muted',
    moments: 'scrollbar-thin flex min-h-0 flex-col gap-2 overflow-y-auto px-3 pb-1',
    moment: 'group/moment flex gap-2.5 rounded-lg bg-surface/[0.04] p-2.5',
    momentNumber:
      'flex size-5 shrink-0 items-center justify-center rounded-full bg-surface/[0.08] text-[10px] font-semibold tabular-nums',
    momentBody: 'flex min-w-0 flex-1 flex-col gap-1.5',
    layers: 'flex flex-wrap gap-1',
    layer:
      'flex h-5 max-w-48 cursor-pointer items-center gap-1 rounded-md bg-primary/12 px-1.5 text-[10px] font-medium text-primary outline-none hover:bg-primary/20 focus-visible:ring-1 focus-visible:ring-panel-focus',
    layerName: 'truncate',
    page: 'flex h-5 items-center rounded-md bg-surface/[0.06] px-1.5 text-[10px] text-muted',
    text: 'min-h-[2.75rem] w-full resize-none rounded-md bg-transparent px-1 py-0.5 text-xs leading-relaxed text-surface outline-none focus-visible:bg-surface/[0.05] focus-visible:ring-1 focus-visible:ring-panel-focus',
    remove: 'opacity-0 group-focus-within/moment:opacity-100 group-hover/moment:opacity-100',
    footer: 'flex items-center justify-end gap-1.5 px-3 py-3'
  }
})

/** The document's automations: each one a row with its switch and, when on, its choices. */
export const frameAutomations = tv({
  slots: {
    list: 'flex flex-col gap-2',
    item: 'flex flex-col gap-2 rounded-lg bg-panel-field p-3',
    head: 'flex items-start gap-3',
    icon: 'mt-0.5 size-4 shrink-0 text-muted',
    titles: 'flex min-w-0 flex-1 flex-col gap-0.5',
    title: 'text-xs font-medium text-surface',
    hint: 'text-[11px] text-muted',
    chips: 'flex flex-wrap gap-1 pl-7',
    chip: 'flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 text-[11px] text-muted shadow-[inset_0_0_0_1px_var(--color-border)] outline-none hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus data-[state=on]:bg-primary/12 data-[state=on]:text-primary data-[state=on]:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-primary)_35%,transparent)]',
    chipSize: 'text-[10px] tabular-nums opacity-70',
    field: 'pl-7',
    warning: 'pl-7 text-[11px] text-warning-text',
    note: 'text-[11px] text-muted',
    row: 'flex items-center gap-2',
    rowLabel: 'flex-1 text-[10px] text-muted',
    rowValue: 'text-[11px] text-surface tabular-nums'
  }
})
