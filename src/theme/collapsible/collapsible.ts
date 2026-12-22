import { tv } from 'tailwind-variants'

import { accentRing, fills, row } from '../vocabulary'

/**
 * Folds content open and shut by its measured height. Anything built on Reka's collapsible can
 * wear it, whatever its header looks like.
 */
export const collapsibleContentMotion = [
  'overflow-hidden duration-150',
  'data-[state=open]:animate-collapsible-down motion-reduce:data-[state=open]:animate-none',
  'data-[state=closed]:animate-collapsible-up motion-reduce:data-[state=closed]:animate-none'
].join(' ')

export const collapsibleTheme = {
  slots: {
    // Only the wrapper is animated: padding or a border on it would snap at the end, so those go
    // on what the owner puts inside.
    content: collapsibleContentMotion,
    trigger: [row, fills, 'group gap-2 text-left text-xs text-surface', accentRing],
    icon: 'size-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none',
    label: 'min-w-0',
    header: [row, 'gap-3'],
    actions: 'shrink-0',
    root: ''
  }
}

export const collapsible = tv(collapsibleTheme)

export type CollapsibleTheme = typeof collapsibleTheme

export default collapsibleTheme
