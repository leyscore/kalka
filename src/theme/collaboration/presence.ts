import { tv } from 'tailwind-variants'

import { motionStyles } from '@/theme/motion/styles'
import { floatingSurface } from '@/theme/overlay'

const ROW = 'flex h-7 min-w-0 items-center gap-2'
const NAME =
  'min-w-0 cursor-default truncate text-left text-[11px] text-surface outline-none focus-visible:ring-1 focus-visible:ring-panel-focus'

/** People, each followed by the agents they run. */
export const presenceList = tv({
  slots: {
    root: 'flex flex-col gap-0.5',
    person: ROW,
    personName: `${NAME} flex-1`,
    agent: `${ROW} pl-8`,
    agentIcon: 'size-3.5 shrink-0',
    // A callsign keeps its width; what the agent does beside it is cut short first.
    agentName: NAME,
    agentNameInput:
      'h-6 min-w-0 flex-1 rounded border border-accent bg-input px-1.5 text-[11px] text-surface outline-none',
    activity: 'min-w-0 flex-1 truncate text-right text-[10px] text-muted'
  }
})

/** The floating card such a list opens in, with a heading when it is about one page. */
export const presenceCard = tv({
  slots: {
    root: ['z-50 w-60 p-2', floatingSurface, motionStyles.floating],
    heading: 'mb-2 flex items-center gap-2 border-b border-border px-1 pb-2',
    title: 'text-xs text-muted'
  }
})

/** Who works on a page, in a list of pages: a dot per person and a sparkle per agent. */
export const presenceMarkers = tv({
  slots: {
    root: 'flex shrink-0 items-center gap-1',
    person: 'size-2 rounded-full',
    agent: 'size-3',
    rest: 'text-[10px] leading-none text-muted'
  }
})

/** Around a canvas that follows someone: a border in their color and a bar to stop. */
export const followFrame = tv({
  slots: {
    root: 'pointer-events-none absolute inset-0 z-30 border-2',
    bar: 'pointer-events-auto absolute top-0 left-1/2 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1.5 rounded-b-md py-1 pr-1 pl-2.5 text-[11px] font-medium shadow-md',
    icon: 'size-3 shrink-0',
    who: 'min-w-0 truncate',
    stop: 'shrink-0 cursor-pointer rounded bg-current/15 px-1.5 py-0.5 text-[11px] font-medium outline-none hover:bg-current/25 focus-visible:ring-1 focus-visible:ring-current'
  }
})
