import { tv } from 'tailwind-variants'

/** The chat's field: what the message is about on top, then the text, then who answers and how hard. */
export const chatComposerTheme = tv({
  slots: {
    // Alone in the toolbar's place, the field is its own card.
    root: 'shrink-0 border-t border-border p-2.5 in-data-[slot=canvas-prompt]:border-0 in-data-[slot=canvas-prompt]:p-0 in-data-[slot=chat-card]:border-0 in-data-[slot=home-prompt]:border-0 in-data-[slot=home-prompt]:p-0',
    form: 'relative',
    text: 'block min-h-12 w-full resize-none overflow-y-auto bg-transparent px-3 pt-2.5 pb-1 text-xs leading-relaxed text-surface outline-none placeholder:text-muted disabled:cursor-not-allowed disabled:opacity-60 in-data-[slot=home-prompt]:min-h-14 in-data-[slot=home-prompt]:px-3.5 in-data-[slot=home-prompt]:pt-3 in-data-[slot=home-prompt]:text-sm',
    toolIcon: 'size-3.5',
    attachIcon: 'size-4',
    // Who answers, then how hard: a narrow panel keeps the agent, and the effort comes back as it widens.
    model: '@container flex min-w-0 items-center gap-1 pr-1',
    effort: 'hidden min-w-0 @[7.5rem]:flex',
    optionRow: 'relative pl-7',
    optionMark: 'absolute left-2',
    about:
      '@container flex min-w-0 items-center gap-1.5 rounded-t-xl border-b border-hairline p-1.5',
    aboutLabel: 'hidden shrink-0 pl-1 text-[11px] text-muted @[19rem]:inline',
    aboutChips: 'flex min-w-0 flex-1 items-center gap-1 overflow-hidden',
    aboutChip:
      'inline-flex h-[22px] max-w-40 min-w-10 items-center gap-1 rounded-md bg-hover px-1.5 text-[11px] font-medium text-surface',
    aboutChipIcon: 'size-3 shrink-0',
    aboutChipLabel: 'truncate',
    aboutRemove:
      '-mr-0.5 flex size-4 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-hover',
    aboutRemoveIcon: 'size-2.5',
    point:
      'inline-flex h-[22px] shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11px] whitespace-nowrap text-muted hover:bg-hover hover:text-surface disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-muted data-[state=on]:text-primary',
    pointIcon: 'size-3 shrink-0',
    pointLabel: 'hidden @[22rem]:inline',
    // The microphone: a quiet icon until it listens, then a small live wave in the accent.
    dictate:
      'data-[state=listening]:bg-accent/15 data-[state=listening]:text-primary data-[state=starting]:text-primary data-[state=preparing]:animate-pulse data-[state=preparing]:text-primary data-[state=transcribing]:animate-pulse data-[state=transcribing]:text-primary',
    // Why dictation stopped: the reason on one line, what to do under it, and a close in the corner.
    dictateProblem:
      'grid w-full min-w-0 basis-full grid-cols-[auto_1fr_auto] items-start gap-x-2 gap-y-1.5 rounded-lg bg-group py-1.5 ps-2.5 pe-1 text-[11px] leading-snug text-muted',
    dictateProblemIcon: 'mt-px size-3.5 shrink-0 text-warning-text',
    dictateProblemText: 'min-w-0 self-center text-surface',
    dictatePrepareIcon: 'mt-px size-3.5 shrink-0 text-link',
    dictatePrepareHint: 'block text-muted',
    dictatePrepareBar: 'col-start-2 h-1 w-full overflow-hidden rounded-full bg-link/20',
    dictatePrepareFill: 'block h-full rounded-full bg-link transition-[width] duration-300',
    dictateProblemAction: 'col-start-2 justify-self-start',
    dictateProblemClose: 'col-start-3 row-start-1 -my-0.5',
    dictateWave: 'flex h-3.5 items-center gap-[2px]',
    dictateBar:
      'h-full w-[2px] origin-center rounded-full bg-current motion-safe:animate-dictate-wave [&:nth-child(2)]:[--wave-delay:-0.3s] [&:nth-child(3)]:[--wave-delay:-0.6s]',
    send: 'size-7 rounded-lg bg-accent text-white hover:bg-accent/90 hover:text-white',
    stop: 'size-7 rounded-lg bg-hover text-surface',
    stopMark: 'size-2 rounded-[2px] bg-current'
  }
})
