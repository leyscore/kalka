import { tv } from 'tailwind-variants'

/**
 * The Project panel: what Kalka knows about the project, in four blocks (brief, rules,
 * decisions, references) above the skills and documents. Each block is a
 * card under its name, with the line that adds to it at the end; the name counts what it holds.
 */
export const projectPanel = tv({
  slots: {
    root: 'flex min-h-0 flex-1 flex-col overflow-y-auto pb-3',
    header: 'shrink-0 px-4 pt-3 pb-2',
    title: 'text-xs font-semibold text-surface',
    intro: 'mt-1 text-xs leading-relaxed text-muted',
    group: 'mx-4 flex flex-col border-t border-hairline pt-2 pb-4',
    heading: 'flex h-8 items-center gap-1.5 text-xs font-semibold text-surface',
    count: 'font-normal text-muted tabular-nums',
    add: '-me-1 ms-auto size-6 rounded-md',
    /** What a block holds, in one quiet card with a rule between its lines. */
    card: 'flex flex-col divide-y divide-hairline overflow-hidden rounded-lg border border-hairline bg-group',
    hint: 'px-3 py-2 text-xs leading-relaxed text-muted',
    note: 'text-xs leading-relaxed text-muted',
    /** A brief field: its label above a borderless text area that grows with what is written. */
    field: 'flex flex-col gap-0.5 px-3 py-2 hover:bg-hover focus-within:bg-hover',
    label: 'text-2xs font-medium text-muted',
    textarea:
      'w-full resize-none bg-transparent text-xs leading-relaxed text-surface outline-none placeholder:text-faint',
    /** A choice among a few, as plain as the text areas around it. */
    select: 'h-5 border-none bg-transparent p-0 text-xs shadow-none hover:bg-transparent',
    /** A small action that reads as a button: a grey pill with an icon and a verb. */
    pill: 'flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-group px-2.5 text-2xs font-medium text-surface outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus disabled:cursor-default',
    agent: 'mt-2 self-start',
    row: 'group/row flex min-h-7 items-start gap-1 px-3 py-2 text-xs text-surface hover:bg-hover',
    rowText: 'min-w-0 flex-1 cursor-text leading-relaxed break-words',
    rowInput: 'min-w-0 flex-1 resize-none bg-transparent leading-relaxed text-surface outline-none',
    action:
      'size-6 shrink-0 -my-1 rounded-md opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100',
    /** Where a new line is typed: a field like the panel's others, with its Add button. */
    composer: 'flex h-9 items-center gap-1.5 ps-3 pe-1.5 text-xs text-muted focus-within:bg-hover',
    composerInput: 'min-w-0 flex-1 bg-transparent text-surface outline-none placeholder:text-muted',
    /** What was just removed, with Undo, in place of a notification. */
    undo: 'mb-1.5 flex h-8 items-center gap-2 rounded-md bg-group ps-2.5 pe-1 text-xs text-muted',
    undoText: 'min-w-0 flex-1 truncate',
    /** A decision of the journal. */
    entry: 'group/row relative flex flex-col gap-1 px-3 py-2 text-xs hover:bg-hover',
    entryHead: 'flex items-center gap-1.5 text-2xs text-muted',
    entrySource: 'rounded bg-group px-1.5 py-px text-3xs',
    entryTitle: 'min-w-0 truncate font-medium text-surface',
    entryLine: 'flex gap-1.5 leading-relaxed text-surface',
    entryKey: 'w-14 shrink-0 text-muted',
    entryValue: 'min-w-0 flex-1 break-words',
    entryAside: 'min-w-0 flex-1 break-words text-muted',
    addWhy: 'mt-0.5 self-start',
    entryActions: 'absolute top-1.5 right-1 flex gap-0.5',
    /** References as tiles: a picture, or the site's address on the panel's grey. */
    grid: 'grid grid-cols-2 gap-1.5',
    tile: 'group/row relative flex aspect-[4/3] cursor-pointer flex-col overflow-hidden rounded-lg bg-group text-left outline-none focus-visible:ring-1 focus-visible:ring-panel-focus',
    tileImage: 'min-h-0 w-full flex-1 object-cover',
    tileSite: 'flex min-h-0 flex-1 flex-col items-center justify-center gap-1 px-2 text-muted',
    tileCaption: 'shrink-0 truncate px-2 py-1 text-2xs text-surface',
    tileRemove:
      'absolute top-1 right-1 size-6 rounded-md bg-panel/80 opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100',
    drop: 'data-dragging:rounded-lg data-dragging:bg-hover data-dragging:ring-1 data-dragging:ring-panel-focus',
    error: 'pt-1 text-2xs text-error'
  }
})

/** The line above the chat that says what Kalka knows, and opens the Project panel. */
export const projectKnowledgeLine = tv({
  slots: {
    // The line's width is the chat's, so a narrow chat keeps the counts and drops “Kalka knows:”.
    frame: '@container/knowledge flex min-w-0 shrink-0 justify-center',
    root: 'flex min-h-6 max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-xl bg-group px-2.5 py-1 text-left text-2xs text-muted outline-none hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus',
    icon: 'size-3 shrink-0',
    text: 'min-w-0 text-pretty',
    prefix: 'hidden @[18rem]/knowledge:inline',
    strong: 'text-surface'
  }
})

/** How a component is used, in its Design tab: three fields that look like the panel's own. */
export const componentUsageSection = tv({
  slots: {
    hint: 'text-2xs leading-relaxed text-muted',
    field:
      'flex flex-col gap-0.5 rounded-md bg-panel-field px-2 py-1.5 hover:bg-panel-field-hover tab-within:ring-1 tab-within:ring-panel-focus',
    label: 'text-2xs text-muted',
    textarea:
      'w-full resize-none bg-transparent text-2xs leading-relaxed text-surface outline-none placeholder:text-faint'
  }
})
