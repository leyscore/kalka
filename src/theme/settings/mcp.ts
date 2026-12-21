import { tv } from 'tailwind-variants'

/** The apps that can use Kalka's tools, one line each, then the entry to add by hand. */
export const clientList = tv({
  slots: {
    root: 'flex flex-col gap-3',
    card: 'overflow-hidden rounded-xl border border-hairline bg-group',
    lines: 'flex flex-col divide-y divide-hairline',
    line: 'flex flex-col gap-2 px-3 py-2',
    client: 'flex items-center gap-3',
    dot: 'size-1.5 shrink-0 rounded-full data-[state=connected]:bg-success data-[state=detected]:bg-muted data-[state=missing]:bg-border',
    words: 'min-w-0 flex-1',
    name: 'text-xs font-medium text-surface',
    status: 'text-[11px] text-muted',
    more: 'group flex w-full items-center gap-1.5 border-t border-hairline px-3 py-2 text-left text-[11px] text-muted transition-colors hover:text-surface',
    chevron: 'size-3 transition-transform group-aria-expanded:rotate-90'
  }
})

/** The entry someone copies into an app Kalka cannot set up on its own. */
export const manualClient = tv({
  slots: {
    root: 'rounded-xl border border-hairline bg-group',
    toggle:
      'group flex w-full cursor-pointer items-center gap-1.5 px-3 py-2.5 text-left text-xs font-medium text-surface',
    chevron: 'size-3 text-muted transition-transform group-aria-expanded:rotate-90',
    body: 'p-3',
    title: 'text-xs font-medium text-surface',
    words: 'mt-0.5 mb-2.5 text-xs leading-relaxed text-muted'
  },
  variants: { folded: { true: { body: 'px-3 pt-0 pb-3' } } }
})
export const manualEntry = {
  root: 'bg-surface/[0.04] border-hairline',
  value: 'whitespace-pre-wrap'
}

/** What does not fit on one line of the local server's group, such as its address. */
export const serverPart = tv({
  slots: {
    root: 'px-4 py-2.5',
    title: 'text-xs font-medium text-surface',
    value: 'text-[13px] text-surface',
    path: 'break-all font-mono text-xs text-surface',
    words: 'text-xs leading-relaxed text-muted',
    actions: 'flex flex-wrap gap-2'
  },
  variants: {
    kind: {
      address: { title: 'mb-1' },
      folder: { root: 'flex flex-col gap-2' }
    }
  }
})

export const browserAccess = tv({
  slots: {
    words: 'px-4 py-2.5 text-xs leading-relaxed text-muted',
    state: 'text-xs leading-relaxed text-surface',
    detail: 'mt-1 text-muted'
  }
})
