import { tv } from 'tailwind-variants'

/** Shown when its turn is pointed at or the button itself has the keyboard's focus. */
const revealed = 'opacity-0 focus-visible:opacity-100'

/** One message of the conversation, on the side of whoever wrote it. */
export const chatTurnTheme = tv({
  slots: {
    root: '',
    column: 'min-w-0 space-y-2 select-text'
  },
  variants: {
    from: {
      user: { root: 'flex justify-end', column: 'max-w-[85%]' },
      assistant: {},
      system: {}
    }
  }
})

/** What the agent says sits on the panel itself; only your requests are bubbles. */
export const chatReplyTheme = tv({
  slots: {
    // A reverted reply's edits are gone; its content stays, dimmed, over its actions. Text dims to
    // the muted color rather than through opacity, so it still reads at 4.5:1.
    content: 'space-y-2 data-[reverted=true]:**:text-muted data-[reverted=true]:[&_img]:opacity-50',
    text: 'group/response relative px-1 py-0.5 text-[13px] leading-relaxed text-surface',
    copy: ['absolute right-1 bottom-1 group-hover/response:opacity-100', revealed],
    copyIcon: 'size-3',
    copiedIcon: 'size-3 text-green-400'
  }
})

export const chatRequestTheme = tv({
  slots: {
    root: 'group/request relative',
    bubble:
      'rounded-xl rounded-br-md bg-accent px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-white',
    edit: ['absolute top-1/2 -left-7 -translate-y-1/2 group-hover/request:opacity-100', revealed],
    editIcon: 'size-3',
    instructions: 'flex items-center justify-end gap-1 pe-1 text-[10px] text-muted',
    instructionsIcon: 'size-3',
    retry: 'flex justify-end',
    attachments: 'flex flex-wrap justify-end gap-1.5',
    editor: 'w-72 max-w-full space-y-1.5',
    editorField:
      'block w-full resize-none rounded-xl border border-accent bg-input px-3 py-2 text-xs leading-relaxed text-surface outline-none',
    editorActions: 'flex justify-end gap-1'
  }
})

/** The row under a reply: what became of it, what can be done about it, and what it cost. */
export const chatTurnActionsTheme = tv({
  slots: {
    root: 'flex flex-wrap items-center gap-1',
    note: 'inline-flex items-center gap-1 px-2 text-[11px] text-muted',
    noteIcon: 'size-3',
    review:
      'inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full bg-surface/[0.07] px-2.5 text-[11px] font-medium text-surface shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-surface)_10%,transparent)] transition-[background-color,scale] duration-150 outline-none hover:bg-surface/[0.12] focus-visible:ring-1 focus-visible:ring-panel-focus active:scale-[0.96] motion-reduce:active:scale-100',
    cost: 'ms-auto inline-flex items-center gap-1 px-2 text-[11px] text-muted tabular-nums',
    costPart: 'not-first-of-type:ms-1.5'
  }
})

/** The folded thoughts of a model, on a quiet card of their own. */
export const chatReasoningTheme = tv({
  slots: {
    root: 'rounded-lg border border-hairline bg-group',
    trigger:
      'flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] text-muted hover:bg-hover hover:text-surface',
    mark: 'size-3.5 shrink-0 text-primary',
    label: 'flex-1',
    spinner: 'size-3 animate-spin motion-reduce:animate-none',
    chevron:
      'size-3 transition-transform motion-reduce:transition-none [[data-state=open]>&]:rotate-180',
    thoughts: 'border-t border-border px-2 py-1.5 text-[11px] leading-relaxed text-muted'
  }
})
