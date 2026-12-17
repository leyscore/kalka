import { tv } from 'tailwind-variants'

/**
 * Sections an agent announced and has not built yet, as dashed outlines on the canvas. They live
 * in a layer scaled with the view, so `--ghost-scale` (one over the zoom) keeps strokes and
 * labels at screen size. Nothing animates but a fade in and out.
 */
export const agentGhostTheme = tv({
  slots: {
    layer: 'absolute top-0 left-0 size-0 origin-top-left',
    section:
      'absolute rounded-[calc(10px*var(--ghost-scale))] border-[length:calc(1.5px*var(--ghost-scale))] border-dashed border-accent/70 bg-accent/8 transition-opacity duration-300',
    label:
      'absolute top-[calc(10px*var(--ghost-scale))] left-[calc(12px*var(--ghost-scale))] origin-top-left scale-(--ghost-scale) rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-white',
    badge:
      'absolute flex origin-bottom-right scale-(--ghost-scale) gap-1 rounded bg-accent px-1.5 py-0.5 text-[10px] whitespace-nowrap text-white',
    badgeName: 'font-semibold',
    enter: 'opacity-0',
    leave: 'opacity-0'
  }
})
