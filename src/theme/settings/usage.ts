import { tv } from 'tailwind-variants'

/** The usage page: its filters, then one panel with the totals and a bar for each day. */
export const usagePage = tv({
  slots: {
    root: 'flex flex-col gap-6',
    filters: 'flex flex-wrap items-center justify-between gap-2',
    choices: 'flex flex-wrap items-center gap-2',
    panel: 'overflow-hidden rounded-xl border border-hairline bg-group',
    part: 'flex flex-col gap-2.5',
    heading: 'px-0.5 text-[13px] font-semibold text-surface',
    note: 'px-0.5 text-xs text-muted'
  }
})

export const usageTotals = tv({
  slots: {
    root: 'm-0 grid grid-cols-2 divide-hairline @2xl/settings:grid-cols-4 @2xl/settings:divide-x',
    total: 'flex min-w-0 flex-col gap-0.5 px-4 py-3.5',
    name: 'text-xs text-muted',
    value: 'm-0 text-xl font-semibold text-surface',
    hint: 'm-0 text-[11px] leading-snug text-muted'
  }
})

export const usageChart = tv({
  slots: {
    root: 'border-t border-hairline px-4 py-3.5',
    title: 'text-xs text-muted',
    days: 'm-0 mt-4 flex h-32 list-none items-stretch gap-0.5 border-b border-hairline p-0 sm:gap-1',
    // The whole column answers the pointer, however short its bar.
    day: 'group flex min-w-0 flex-1 items-end',
    bar: 'block w-full rounded-t-[4px] bg-link/80 transition-colors group-hover:bg-link',
    ends: 'mt-1.5 flex justify-between text-[11px] text-muted'
  }
})

/** A table of who used what: the first column names it, the others are numbers. */
export const usageTable = tv({
  slots: {
    root: 'overflow-x-auto rounded-xl border border-hairline bg-group',
    table: 'w-full min-w-[34rem] border-collapse text-[13px]',
    head: 'border-b border-hairline px-4 py-2 text-right text-xs font-normal text-muted first:text-left',
    row: 'border-b border-hairline last:border-0',
    subject: 'max-w-56 px-4 py-2.5 text-left font-normal',
    name: 'block truncate font-medium text-surface',
    hint: 'block truncate text-xs text-muted',
    number: 'px-4 py-2.5 text-right whitespace-nowrap text-surface tabular-nums',
    share: 'flex items-center justify-end gap-2.5',
    track: 'h-1 w-20 overflow-hidden rounded-full bg-link/20',
    fill: 'block h-full rounded-full bg-link',
    percent: 'w-9',
    unknown: 'text-muted'
  }
})
