import { tv } from 'tailwind-variants'

import { column, fills, labelText, row } from './vocabulary'

const headline = 'font-display text-[17px] font-semibold tracking-[-0.01em]'

/** The update window: the release and its notes beside the app's icon, the choices along the foot. */
export const updatePromptTheme = tv({
  slots: {
    title: [headline, 'text-surface'],
    subtitle: 'mt-0.5 text-xs text-muted',
    alert: 'mb-3',
    notes:
      'min-h-0 flex-1 overflow-y-auto rounded-xl border border-hairline bg-group px-3.5 py-3 select-text',
    notesLabel: [labelText, 'font-medium text-muted'],
    notesHeader: 'mt-4 mb-1.5 flex items-baseline justify-between gap-3',
    empty: 'text-xs text-muted',
    progress: 'flex-1',
    spinner: 'size-4 text-muted',
    actions: [row, 'ms-auto gap-2'],
    footer: [row, 'min-h-14 shrink-0 gap-2 border-t border-hairline px-5 py-3'],
    icon: 'size-14 shrink-0',
    content: [column, fills],
    main: 'flex min-h-0 flex-1 gap-4 px-5 pt-5 pb-4',
    root: [column, 'h-full bg-panel text-surface select-none']
  }
})

/** The same window with no release to show: AppPlaceholder with a large app icon over its title. */
export const updateStatusUI = {
  content: 'max-w-sm',
  body: 'mt-4 flex flex-col items-center gap-2 text-xs text-muted',
  label: headline,
  icon: 'mb-3 size-16 rounded-none bg-transparent'
}
