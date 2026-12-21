import { tv } from 'tailwind-variants'

/** What a request carried: a small picture with its name, opening in a viewer. */
export const chatAttachmentTheme = tv({
  slots: {
    card: 'block overflow-hidden rounded-lg border border-border bg-panel-field text-left shadow-xs transition-colors hover:border-muted focus-visible:outline-2 focus-visible:outline-panel-focus',
    thumbnail: 'h-20 w-28 border-b border-border bg-canvas object-contain',
    name: 'block max-w-28 truncate px-1.5 py-1 text-[10px] leading-tight text-surface',
    viewer: 'flex min-h-0 items-center justify-center bg-canvas p-4',
    picture: 'max-h-[75vh] max-w-full object-contain',
    facts: 'border-t border-border px-4 py-2 text-xs text-muted'
  }
})

/** The images a message is about to carry, over the field it is written in. */
export const chatImageDraftTheme = tv({
  slots: {
    list: 'flex flex-wrap gap-1.5',
    item: 'flex max-w-full min-w-0 items-center gap-2 rounded-lg border border-hairline bg-group p-1.5',
    thumbnail: 'size-10 shrink-0 rounded-md border border-border object-cover',
    name: 'min-w-0 flex-1 truncate text-[10px] text-surface',
    removeIcon: 'size-3'
  }
})

/** The thumbnail of a layer the message is about, or a box until it is drawn. */
export const chatLayerThumbnailTheme = tv({
  slots: {
    root: 'size-4 shrink-0 rounded-sm border border-hairline bg-panel-field',
    picture: 'object-contain',
    pending: 'flex items-center justify-center',
    pendingIcon: 'size-2.5 text-muted'
  }
})
