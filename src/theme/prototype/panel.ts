import { tv } from 'tailwind-variants'

/** The Prototype tab: its sections, and the interaction and action editors inside them. */
export const prototypePanel = tv({
  slots: {
    root: 'scrollbar-thin flex-1 overflow-x-hidden overflow-y-auto pb-4',
    note: 'text-[11px] text-muted',
    /** A checkbox with its words, clicked together. */
    check: 'flex cursor-pointer items-center gap-2 py-1 text-[11px] text-muted',
    /** Fields under one another. */
    fields: 'flex flex-col gap-1',
    interaction: 'flex flex-col gap-1 py-1',
    /** A select that shares its row with a button or a number. */
    shared: 'w-auto flex-1',
    number: 'w-20 shrink-0',
    add: 'self-start',
    /** One branch of a conditional, set in from what holds it. */
    branch: 'flex flex-col gap-1 border-l border-border pl-2',
    branchLabel: 'flex-1 text-[11px] font-medium text-muted',
    branchButtons: 'flex gap-1',
    commands: 'mt-2 flex flex-col gap-1.5',
    flow: 'flex items-center gap-1 py-0.5',
    flowIcon: 'size-3.5 shrink-0 text-muted',
    flowName: 'min-w-0 flex-1 truncate text-[11px]',
    background: 'mt-1 flex h-7 items-center gap-2 rounded-md bg-input px-1.5',
    swatch: 'size-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0',
    hex: 'min-w-0 flex-1 border-none bg-transparent font-mono text-[11px] text-surface outline-none',
    graph: 'h-[120px] w-full touch-none rounded bg-input',
    bezierFields: 'grid grid-cols-4 gap-1',
    springFields: 'grid grid-cols-3 gap-1',
    springField: 'flex min-w-0 flex-col gap-0.5',
    springLabel: 'truncate text-[10px] text-muted'
  }
})
