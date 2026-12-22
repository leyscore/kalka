import { tv } from 'tailwind-variants'

/** The conversation as it scrolls, and what floats over its foot. */
export const chatTranscriptTheme = tv({
  slots: {
    root: 'relative min-h-0 flex-1',
    viewport: 'h-full px-3 py-3 [&>div]:h-full',
    emptyIcon: 'size-5',
    turns: 'flex flex-col gap-3',
    thinking: 'flex items-center gap-2 px-1.5 py-1 text-[11px] text-muted',
    continue: 'flex justify-center py-2',
    continueIcon: 'size-3',
    scrollbar: 'flex w-1.5 touch-none p-px select-none',
    scrollbarThumb: 'relative flex-1 rounded-full bg-muted/30',
    latest:
      'absolute right-3 bottom-3 border border-float-border bg-float shadow-(--float-shadow) backdrop-blur-[28px]',
    latestIcon: 'size-4'
  }
})
