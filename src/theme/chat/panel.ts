import { tv } from 'tailwind-variants'

/** The chat as a column: the sky, the conversation, what the agent asks or reports, the field. */
export const chatPanelTheme = tv({
  slots: {
    root: 'relative flex min-w-0 flex-1 flex-col overflow-hidden select-text',
    conversation: 'contents',
    note: 'px-3 py-2 text-xs text-muted',
    failure: 'px-3 py-2 text-xs text-red-400',
    location: 'flex items-center gap-2 px-3 py-1.5 text-xs text-muted',
    locationText: 'min-w-0 flex-1 truncate',
    reconnect: 'px-3 pb-2'
  }
})
