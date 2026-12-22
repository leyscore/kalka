import { tv } from 'tailwind-variants'

import { motionStyles } from '@/theme/motion/styles'
import { floatingSurface } from '@/theme/overlay'

import { parts } from './parts'
import { centered, clipped, column, fills, focusRing, labelText, noteText, row } from './vocabulary'

/** The faint edge that keeps a color sample visible on a panel of the same color. */
const sampleEdge = 'rounded-[3px] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)]'

/** The panel around the issues: its filters and notes stay while the list scrolls. */
const panel = {
  root: [column, 'min-h-0 flex-1'],
  status: [labelText, 'px-3 py-2 text-muted'],
  list: 'scrollbar-thin min-h-0 flex-1 overflow-x-hidden overflow-y-auto pb-2',
  toolbar: [column, 'shrink-0 gap-2 border-b border-border px-3 pt-2 pb-2'],
  toolbarRow: [row, 'min-w-0 gap-1'],
  filters: [row, fills, 'gap-0.5'],
  filter: [
    row,
    labelText,
    focusRing,
    'h-6 cursor-pointer gap-1 rounded px-1.5 text-surface tabular-nums hover:bg-hover data-[state=off]:text-muted data-[state=off]:[&_svg]:opacity-50'
  ]
}

/**
 * One kind of issue, folded over its layers. Hovering the header, or opening its menu, trades the
 * count for the actions; most parts are passed on to AppCollapsible.
 */
const issueGroup = {
  group: 'group/issue border-b border-border/60 last:border-b-0',
  groupHeader: 'group/header relative h-8 gap-0 pr-2 pl-1.5',
  groupActions: [
    row,
    'invisible absolute inset-y-0 right-1.5 gap-0.5',
    'group-focus-within/header:visible group-hover/header:visible group-data-[menu-open]/issue:visible'
  ],
  groupCount: [
    'ml-auto shrink-0 pr-1 text-muted tabular-nums',
    'group-focus-within/header:invisible group-hover/header:invisible group-data-[menu-open]/issue:invisible'
  ],
  groupLabel: [row, fills, 'gap-1.5'],
  groupTitle: [clipped, 'block font-semibold'],
  groupTrigger: [
    labelText,
    'h-7 cursor-pointer gap-1.5 rounded pr-1 focus-visible:ring-1 focus-visible:ring-panel-focus'
  ],
  chevron: 'size-3 text-muted',
  more: 'mb-1 ml-6'
}

/** A layer with the issue: its name, the value found, and the fix that appears on hover. */
const issueRow = {
  rows: 'pb-1',
  rowItem: 'group/row relative',
  row: [
    row,
    labelText,
    'h-7 w-full cursor-default gap-2 pr-2 pl-7 text-left text-surface outline-none hover:bg-hover focus-visible:bg-hover data-[missing]:text-muted data-[selected]:bg-panel-selected-muted'
  ],
  rowName: [clipped, 'flex-1'],
  rowIcon: 'size-3 shrink-0 text-muted',
  rowDetail: [row, 'max-w-[50%] min-w-0 shrink gap-1.5 text-muted tabular-nums'],
  rowDetailText: 'truncate',
  rowTag: [noteText, 'shrink-0 text-muted'],
  rowAction: [
    focusRing,
    'absolute top-1/2 right-1.5 hidden h-5 -translate-y-1/2 cursor-pointer items-center rounded-md px-1.5 text-primary hover:bg-hover',
    'bg-float shadow-[0_0_0_1px_var(--color-float-border)] backdrop-blur-xl',
    'group-focus-within/row:flex group-hover/row:flex'
  ],
  swatch: ['size-2.5 shrink-0', sampleEdge],
  contrastSwatch: [row, noteText, sampleEdge, 'h-3.5 shrink-0 px-[3px] leading-none font-semibold']
}

export const designCheck = tv({ slots: { ...panel, ...issueGroup, ...issueRow } })

/** The Layers panel mark: a severity icon on a layer, a dot on a collapsed layer holding issues. */
export const layerIssueMark = tv(
  parts({
    dot: {
      base: 'size-1.5 rounded-full',
      on: {
        severity: { info: 'bg-issue-info', warning: 'bg-issue-warning', error: 'bg-issue-error' }
      }
    },
    root: [centered, 'size-4 shrink-0']
  })
)

/** The page list badge: the count of errors and warnings, in the most severe color. */
export const pageIssueBadge = tv({
  variants: {
    severity: { warning: 'bg-issue-warning text-black', error: 'bg-issue-error text-white' }
  },
  base: [
    centered,
    noteText,
    'h-3.5 min-w-3.5 shrink-0 rounded-full px-1 leading-none font-semibold tabular-nums'
  ]
})

/** What a mark on the canvas says when hovered: the layer, its worst issues, and how to act. */
export const issueTooltip = tv({
  slots: {
    header: [row, 'gap-1.5 px-2.5 pt-0.5 pb-1 font-semibold'],
    headerText: clipped,
    headerIcon: 'size-3 shrink-0 text-muted',
    item: 'flex items-start gap-1.5 px-2.5 py-1',
    itemTitle: 'truncate',
    itemDetail: 'truncate text-muted tabular-nums',
    itemBody: fills,
    itemIcon: 'mt-px',
    hint: 'mt-1 border-t border-border px-2.5 pt-1.5 text-muted',
    more: 'px-2.5 py-1 pl-7 text-muted',
    content: [
      labelText,
      'pointer-events-none z-50 w-64 py-1.5',
      floatingSurface,
      motionStyles.popup
    ]
  }
})
