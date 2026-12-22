import { tv } from 'tailwind-variants'

/** What an edit changed: how much of the picture, then the picture itself, then the layers. */
export const chatChangeTheme = tv({
  slots: {
    root: 'space-y-2',
    summary: 'flex items-center justify-between gap-2 text-[10px] text-muted',
    highlightIcon: 'size-3.5',
    // Two pictures of the same size, one on top of the other, whichever way they are compared.
    // While the changed pixels show, the result under them fades.
    pictures:
      'relative w-full max-w-full overflow-hidden rounded border border-border bg-input select-none data-[mode=highlight]:[&>img:first-child]:opacity-40',
    overlaid: 'absolute inset-0 size-full object-contain',
    halves: '@container absolute inset-0',
    half: 'relative h-full overflow-hidden',
    // `cqw` is the width of both halves: a picture is drawn whole, held to its outer edge, and
    // its half shows the part that fits.
    halfPicture:
      'absolute inset-y-0 h-full w-[100cqw] max-w-none object-contain data-[side=after]:right-0 data-[side=before]:left-0',
    halfLabel:
      'pointer-events-none absolute top-1 rounded bg-black/55 px-1 py-px text-[10px] font-medium text-white data-[side=after]:right-1 data-[side=before]:left-1',
    seam: 'bg-accent shadow-[0_0_0_1px_rgb(0_0_0/0.25)]'
  }
})
