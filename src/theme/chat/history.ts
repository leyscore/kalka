import { tv } from 'tailwind-variants'

import iconButton from '@/theme/button/icon-button'
import { motionStyles } from '@/theme/motion/styles'
import { floatingSurface } from '@/theme/overlay'

/** The top of the chat: the sky, the conversation's name and its menu, and its rename form. */
export const chatHeaderTheme = tv({
  slots: {
    root: 'relative shrink-0 overflow-hidden border-b border-border data-sky:chat-sky',
    bar: 'relative flex min-w-0 items-center gap-1 px-2 py-1.5',
    icon: 'size-3.5 shrink-0',
    list: 'flex min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-md px-1 py-1 text-left text-xs text-surface outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus disabled:opacity-50',
    title: 'min-w-0 flex-1 truncate',
    menuTrigger: [iconButton.base, iconButton.variants.size.sm],
    renameForm: 'space-y-2 border-t border-border p-2',
    renameActions: 'flex justify-end gap-1'
  }
})

/** The list the conversation's name opens: a search, this document or all, and the results. */
export const conversationPickerTheme = tv({
  slots: {
    trigger:
      'flex min-w-0 flex-1 items-center gap-1 rounded px-1.5 py-1 text-left text-xs text-surface hover:bg-hover disabled:opacity-50',
    current: 'min-w-0 flex-1 truncate',
    icon: 'size-3.5 shrink-0',
    popover: [floatingSurface, motionStyles.floating, 'z-50 w-80 max-w-[calc(100vw-1rem)] p-2'],
    scopes: 'my-2 flex gap-1',
    scope:
      'flex-1 rounded px-2 py-1 text-[11px] text-muted hover:bg-hover aria-pressed:bg-hover aria-pressed:text-surface',
    results: 'max-h-64 space-y-0.5 overflow-y-auto',
    result:
      'flex w-full items-center gap-2 rounded px-2 py-2 text-left hover:bg-hover focus-visible:outline-panel-focus aria-[current=true]:bg-hover',
    resultText: 'min-w-0 flex-1 truncate',
    resultTitle: 'block truncate text-xs',
    resultDocument: 'block truncate text-[10px] text-muted',
    nothing: 'px-2 py-4 text-center text-xs text-muted'
  }
})

/** A one-line field of the chat's header: the search and the new name. */
export const chatHeaderField =
  'w-full rounded-md border border-transparent bg-panel-field px-2.5 py-1.5 text-xs outline-none placeholder:text-muted tab-focus:border-panel-focus'
