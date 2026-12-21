import { tv } from 'tailwind-variants'

import { collapsibleContentMotion } from '@/theme/collapsible/collapsible'

/** The recorded events in Settings › Diagnostics: one line each, its details folded under it. */
export const eventList = tv({
  slots: {
    root: 'space-y-2',
    filters: 'flex flex-wrap items-center justify-between gap-2',
    line: 'flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left text-[11px] hover:bg-panel-field',
    summary: 'flex min-w-0 items-center gap-2',
    mark: 'size-3.5 shrink-0',
    title: 'block truncate text-surface',
    subtitle: 'block truncate text-[11px] text-muted',
    time: 'shrink-0 text-muted',
    content: collapsibleContentMotion,
    details: 'space-y-1.5 px-3 pb-2.5 pl-8.5 font-mono text-[11px] text-muted',
    facts: 'grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5',
    fact: 'min-w-0 break-words text-surface',
    stack:
      'scrollbar-thin max-h-48 overflow-auto rounded-md border border-hairline bg-panel-field p-2 whitespace-pre',
    empty: 'px-1 text-[11px] text-muted',
    footer: 'flex items-center justify-between text-[11px] text-muted'
  },
  variants: {
    level: {
      info: { mark: 'text-muted' },
      warning: { mark: 'text-warning-text' },
      error: { mark: 'text-error' }
    }
  }
})
