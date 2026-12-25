import { tv } from 'tailwind-variants'

/**
 * The Account section's cards: the person, with their avatar, their name and a preview of how their
 * cursor looks to teammates; and the place their work is shared, a Kalka server or Cloud.
 */
export const accountCard = tv({
  slots: {
    root: 'overflow-hidden rounded-2xl border border-hairline bg-group',
    header: 'flex items-start gap-3.5 px-5 py-4',
    icon: 'flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface/[0.07] text-surface',
    heading: 'min-w-0 flex-1',
    title: 'm-0 text-md font-semibold text-surface',
    description: 'm-0 mt-0.5 text-xs leading-relaxed text-muted',
    status:
      'inline-flex shrink-0 items-center gap-1.5 rounded-full bg-success/12 px-2.5 py-1 text-2xs font-medium text-success',
    body: 'border-t border-hairline px-5 py-4'
  }
})

export const accountProfile = tv({
  slots: {
    /** Side by side while the page is wide enough for both, whatever the sidebar takes of the window. */
    root: 'grid overflow-hidden rounded-2xl border border-hairline bg-group @[640px]/settings:grid-cols-[minmax(0,1fr)_280px]',
    person: 'flex items-start gap-4 p-5',
    avatar:
      'group relative size-16 shrink-0 cursor-pointer overflow-hidden rounded-full border-0 bg-transparent p-0 shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] outline-none focus-visible:ring-2 focus-visible:ring-accent',
    avatarImage: 'size-full object-cover [image-rendering:pixelated]',
    avatarHover:
      'absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100',
    fields: 'flex min-w-0 flex-1 flex-col gap-1.5',
    label: 'text-xs font-medium text-surface',
    hint: 'm-0 text-2xs leading-relaxed text-muted',
    /** Moved left by the buttons' padding, so their icons line up with the field above. */
    actions: 'mt-1.5 -ml-2 flex flex-wrap gap-1',
    action:
      'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-transparent px-2 text-xs text-surface transition-colors outline-none hover:bg-panel-field focus-visible:ring-2 focus-visible:ring-accent',
    error: 'm-0 text-2xs text-error',
    preview:
      'relative min-h-[148px] border-t border-hairline bg-canvas [background-image:radial-gradient(rgb(127_127_127/0.22)_1px,transparent_1px)] [background-size:14px_14px] @[640px]/settings:border-t-0 @[640px]/settings:border-l',
    previewLabel:
      'absolute top-3 left-4 font-mono text-3xs font-medium tracking-[0.08em] text-muted uppercase',
    cursor: 'absolute top-[58px] left-[72px] flex items-start',
    pointer: 'relative size-[18px] shrink-0 drop-shadow-sm',
    /** The arrow drawn twice: white behind as its outline, the person's color inset over it. */
    pointerEdge: 'absolute inset-0 bg-white [clip-path:polygon(0_0,100%_44%,58%_56%,40%_100%)]',
    pointerFill: 'absolute inset-[2.5px] [clip-path:polygon(0_0,100%_44%,58%_56%,40%_100%)]',
    tag: 'mt-4 -ml-1 flex max-w-[200px] items-center gap-1.5 rounded-md rounded-tl-[2px] py-1 pr-2 pl-1 text-xs font-medium shadow-[0_2px_6px_rgb(0_0_0/0.18)]',
    tagImage: 'size-4 shrink-0 rounded-full bg-white/80 object-cover [image-rendering:pixelated]'
  }
})
