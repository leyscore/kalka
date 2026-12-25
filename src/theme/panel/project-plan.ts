import { tv } from 'tailwind-variants'

/**
 * The pages of a project, in its panel and in the New project dialog: a card of pages, each a
 * line with its name over its sections in a row of words, which open into a list to edit.
 */
export const projectPlan = tv({
  slots: {
    pages: 'divide-y divide-hairline',
    page: 'group/page flex flex-col data-dragging:opacity-50',
    head: 'grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-1 py-2 ps-1.5 pe-2 hover:bg-hover',
    toggle:
      'flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted outline-none hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus',
    chevron: 'size-3 transition-transform duration-150 motion-reduce:transition-none',
    name: 'w-full resize-none bg-transparent text-xs leading-5 font-medium text-surface outline-none',
    summary:
      'col-span-2 col-start-2 cursor-pointer truncate text-left text-2xs leading-relaxed text-muted outline-none hover:text-surface focus-visible:underline',
    actions: 'flex items-center',
    /** Shows as the page is pointed at or holds the focus, on the line of its name. */
    action:
      'size-5 shrink-0 rounded-md opacity-0 group-focus-within/page:opacity-100 group-hover/page:opacity-100 [@media(hover:none)]:opacity-100',
    /** Always there, so that the pages already drawn tell apart. */
    drawn: 'size-5 shrink-0 rounded-md',
    sections: 'pb-1 ps-6.5',
    section: 'group/section data-dragging:opacity-50',
    sectionRow: 'flex items-start gap-1.5 rounded-md py-1 ps-1.5 pe-2 hover:bg-hover',
    grip: 'mt-1 size-3 shrink-0 cursor-grab text-faint',
    sectionName:
      'min-w-0 flex-1 resize-none bg-transparent text-xs leading-5 text-surface outline-none',
    sectionRemove:
      'size-5 shrink-0 rounded-md opacity-0 group-hover/section:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
    composer: 'flex h-7 items-center gap-1.5 ps-1.5 pe-2 text-xs text-muted',
    foot: 'mt-2 flex flex-wrap items-center gap-1.5',
    failure: 'mt-2 text-2xs text-error'
  },
  variants: {
    open: { true: { chevron: 'rotate-90' } }
  }
})
