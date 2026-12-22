import { tv } from 'tailwind-variants'

import { settingsColumn } from '@/theme/settings/shell'

/** Settings › Tool access: whose tools and a search above, then each tool with its switch. */
export const toolAccess = tv({
  slots: {
    bar: 'shrink-0 border-b border-hairline px-5 pt-4 pb-3 sm:px-8 md:pt-11',
    toolbar: `${settingsColumn} flex flex-wrap items-center gap-2`,
    count: 'text-xs text-muted',
    search: 'ml-auto min-w-40 flex-1 sm:max-w-60',
    intro: 'pb-3 text-xs leading-relaxed text-muted',
    notice: 'border-t border-hairline pt-3 text-xs leading-relaxed text-muted',
    group: 'border-b border-hairline',
    list: 'divide-y divide-border',
    tool: 'flex items-start gap-3 py-3',
    words: 'min-w-0 flex-1',
    name: 'break-all text-xs font-medium text-surface',
    description: 'mt-1 text-xs leading-relaxed text-muted'
  }
})
