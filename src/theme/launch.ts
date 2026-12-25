import { tv } from 'tailwind-variants'

/** The Prepare for launch dialog: the site and its pages on the left, one of them on the right. */
export const launchDialogTheme = tv({
  slots: {
    body: 'flex min-h-[min(27rem,50vh)] flex-1 p-0 @container/launch',
    list: 'scrollbar-thin flex w-48 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-hairline p-2',
    group: 'px-2 pt-3 pb-1 text-2xs text-muted',
    entry:
      'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-surface outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-panel-focus aria-[current=true]:bg-panel-field aria-[current=true]:font-medium',
    entryName: 'min-w-0 flex-1 truncate',
    gap: 'size-1.5 shrink-0 rounded-full bg-warning-action',
    detail: 'scrollbar-thin min-w-0 flex-1 overflow-y-auto p-5',
    footer: 'justify-start',
    space: 'flex-1',
    framework: 'w-32'
  }
})

/** One part of it: what people will see, changed in place, and what no preview shows below. */
export const launchPartTheme = tv({
  slots: {
    previews: 'grid grid-cols-1 items-start gap-6 @2xl/launch:grid-cols-2',
    site: 'flex flex-col gap-6',
    fields: 'grid grid-cols-1 items-start gap-x-4 gap-y-5 @lg/launch:grid-cols-3',
    field: 'flex min-w-0 flex-col gap-1.5',
    label: 'text-xs text-muted',
    picture: 'flex items-center gap-2',
    pictureName: 'min-w-0 truncate text-xs text-muted'
  }
})

/** Search results, links and tabs as people meet them elsewhere. */
export const launchPreviewTheme = tv({
  slots: {
    root: 'flex flex-col gap-1.5',
    caption: 'text-2xs text-muted',
    card: 'overflow-hidden rounded-lg border border-hairline bg-panel',
    result: 'flex flex-col gap-1 p-3',
    source: 'flex items-center gap-2',
    icon: 'grid size-6 shrink-0 place-items-center overflow-hidden rounded-full bg-panel-field text-muted',
    iconPicture: 'size-4 object-contain',
    sourceName: 'truncate text-xs text-surface',
    address: 'truncate text-2xs text-muted',
    editable:
      '-mx-1.5 block field-sizing-content resize-none rounded-md px-1.5 py-0.5 outline-none hover:bg-hover focus:bg-panel-field focus-visible:ring-1 focus-visible:ring-panel-focus',
    hint: 'text-2xs leading-relaxed text-muted',
    image: 'block aspect-[1200/630] w-full bg-panel-field object-cover',
    imageActions: 'absolute right-2 bottom-2 flex gap-1.5',
    imageAction: 'bg-panel text-surface shadow-md hover:bg-panel-field',
    link: 'flex flex-col gap-0.5 border-t border-hairline px-3 py-2',
    linkTitle: 'line-clamp-1 text-xs font-medium text-surface',
    linkText: 'line-clamp-2 text-2xs leading-relaxed text-muted',
    window: 'overflow-hidden rounded-lg border border-hairline bg-panel-field',
    tabs: 'flex items-end px-2 pt-2',
    tab: 'flex max-w-64 min-w-0 items-center gap-2 rounded-t-md bg-panel px-3 py-1.5 text-xs text-surface',
    tabIcon: 'grid size-4 shrink-0 place-items-center text-muted',
    tabName: 'truncate',
    bar: 'bg-panel p-2'
  },
  variants: {
    look: {
      title: { editable: 'text-base leading-snug text-primary placeholder:text-primary' },
      text: { editable: 'text-xs leading-relaxed text-surface placeholder:text-muted' }
    }
  }
})
