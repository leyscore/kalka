import { tv } from 'tailwind-variants'

/** The question an agent's tool call waits on: what it wants to run, then the agent's answers. */
export const chatPermissionTheme = tv({
  slots: {
    overlay: 'z-50',
    content: 'w-80 rounded-lg p-4 shadow-xl',
    title: 'text-sm font-semibold text-surface',
    description: 'mt-2 text-xs text-muted',
    input: 'mt-2 max-h-32 overflow-auto rounded bg-input p-2 text-[10px] text-muted',
    answers: 'mt-4 flex flex-col gap-2',
    allow: 'w-full rounded bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent/90',
    reject:
      'w-full rounded-md bg-panel-field px-3 py-1.5 text-xs text-subtle hover:bg-panel-field-hover hover:text-surface'
  }
})
