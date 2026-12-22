import { tv } from 'tailwind-variants'

import { motionStyles } from '@/theme/motion/styles'
import { floatingFit, floatingSurface } from '@/theme/overlay'
import { clipped, focusRing, labelText, row } from '@/theme/vocabulary'

const LINE = [row, 'h-7 min-w-0 gap-2']
const NAME = [clipped, labelText, focusRing, 'cursor-default text-left text-surface']

/** People, each followed by the agents they run. */
export const presenceList = tv({
  slots: {
    root: 'flex flex-col gap-0.5',
    person: LINE,
    personName: [NAME, 'flex-1'],
    agent: [LINE, 'pl-8'],
    agentIcon: 'size-3.5 shrink-0',
    // A callsign keeps its width; what the agent does beside it is cut short first.
    agentName: NAME,
    agentNameInput:
      'h-6 min-w-0 flex-1 rounded border border-accent bg-input px-1.5 text-2xs text-surface outline-none',
    activity: 'min-w-0 flex-1 truncate text-right text-3xs text-muted'
  }
})

/** The floating card such a list opens in, with a heading when it is about one page. */
export const presenceCard = tv({
  slots: {
    root: ['z-50 w-60 p-2', floatingSurface, floatingFit, motionStyles.floating],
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
    rest: 'text-3xs leading-none text-muted'
  }
})

/** Around a canvas that follows someone: a border in their color and a bar to stop. */
export const followFrame = tv({
  slots: {
    bar: [
      row,
      labelText,
      'pointer-events-auto absolute top-0 left-1/2 max-w-[calc(100%-1rem)] -translate-x-1/2 gap-1.5 rounded-b-md py-1 pr-1 pl-2.5 font-medium shadow-md'
    ],
    who: clipped,
    stop: [
      labelText,
      'shrink-0 cursor-pointer rounded bg-current/15 px-1.5 py-0.5 font-medium outline-none hover:bg-current/25 focus-visible:ring-1 focus-visible:ring-current'
    ],
    icon: 'size-3 shrink-0',
    root: 'pointer-events-none absolute inset-0 z-30 border-2'
  }
})
