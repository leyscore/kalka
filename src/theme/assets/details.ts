import { tv } from 'tailwind-variants'

/** The dialog about one component: its picture on the left, what is known of it on the right. */
export const assetDetails = tv({
  slots: {
    header: 'flex items-center justify-between border-b border-border px-4 py-3',
    identity: 'flex min-w-0 items-center gap-2',
    icon: 'size-4 shrink-0 text-component',
    kind: 'mt-0.5 text-[11px] text-muted',
    close:
      'flex size-7 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-hover hover:text-surface',
    body: 'grid min-h-0 grid-cols-[260px_1fr] gap-0',
    aside: 'border-r border-border p-4',
    facts: 'min-w-0 p-4',
    heading: 'text-[11px] text-muted',
    description: 'mt-1 text-xs leading-5 text-surface',
    libraryKey: 'mt-1 text-xs break-all text-muted',
    properties: 'mt-2 flex flex-col gap-2',
    property: 'rounded-md border border-hairline bg-group px-2 py-1.5',
    propertyName: 'text-xs font-medium text-surface',
    propertyValues: 'mt-1 text-[11px] text-muted'
  }
})

export const assetPreview = tv({
  slots: {
    root: 'flex h-36 items-center justify-center overflow-hidden rounded-lg border border-border bg-canvas/60',
    picture: 'max-h-[120px] max-w-[210px] object-contain',
    placeholder: 'text-center',
    spinner: 'mx-auto size-5 animate-spin text-muted motion-reduce:animate-none',
    icon: 'mx-auto size-8 text-component',
    name: 'mt-2 max-w-44 truncate text-xs font-medium text-surface'
  }
})
