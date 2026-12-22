import { tv } from 'tailwind-variants'

/** A design-reference library's own mark, on the ground its website gives it. */
export const libraryMark = tv({
  slots: {
    root: 'grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg',
    logo: 'size-full object-contain'
  },
  variants: {
    library: {
      inspo: { root: 'bg-[#F4F1EC]' },
      // Its mark turns black on a light page, but keeps its own black ground here.
      mobbin: { root: 'bg-black p-1', logo: 'scheme-dark' },
      refero: { root: 'bg-white p-1' }
    }
  }
})

/** The libraries as rows: in the Attach menu, or among the lines of a Settings group. */
export const libraryList = tv({
  slots: {
    row: 'flex items-center gap-3',
    words: 'min-w-0 flex-1',
    name: 'block font-medium text-surface',
    hint: 'block leading-snug text-muted',
    error: 'block leading-snug text-error',
    controls: 'flex shrink-0 items-center gap-1.5'
  },
  variants: {
    place: {
      menu: {
        row: 'rounded-md px-2 py-1.5',
        name: 'text-xs',
        hint: 'text-[11px]',
        error: 'text-[11px]'
      },
      settings: {
        row: 'min-h-12 px-4 py-2.5',
        name: 'text-[13px]',
        hint: 'mt-0.5 text-xs',
        error: 'mt-0.5 text-xs'
      },
      welcome: {
        row: 'px-3.5 py-3',
        name: 'text-[13px]',
        hint: 'mt-0.5 text-xs',
        error: 'mt-0.5 text-xs'
      }
    }
  }
})

/** What a message can carry, from one button of the field. */
export const attachMenu = tv({
  slots: {
    content: 'z-50 w-80 max-w-(--reka-popover-content-available-width) p-1.5',
    trigger: 'size-4',
    choice:
      'flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 text-left text-xs text-surface outline-none hover:bg-hover focus-visible:bg-hover disabled:cursor-default disabled:opacity-50',
    icon: 'size-4 shrink-0 text-muted',
    site: 'flex flex-col gap-1.5 px-2 py-1.5',
    siteLine: 'flex items-center gap-1.5',
    siteField: 'min-w-0 flex-1',
    siteWrong: 'text-[11px] leading-snug text-error',
    line: 'my-1.5 border-t border-hairline',
    heading: 'px-2 pt-1 pb-1 text-[11px] text-muted'
  }
})

/** Under Home's request until a library is connected: that the agent could look at real screens. */
export const libraryReminder = tv({
  slots: {
    root: 'mt-2 flex items-center gap-2.5 rounded-xl border border-hairline bg-panel px-3 py-2 text-left text-xs text-surface',
    marks: 'flex shrink-0 gap-1',
    mark: 'size-5 rounded-md',
    text: 'min-w-0 flex-1'
  }
})
