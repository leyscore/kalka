import { tv } from 'tailwind-variants'

/**
 * The outline and the tag an agent leaves on a screen it finished: a pill in the agent's color (`--agent`) over
 * the screen's top-right corner, where its name showed while it worked, so the same place says it
 * is done. They come in once and stay still.
 */
export const agentDoneTheme = tv({
  slots: {
    outline: 'absolute outline-2 outline-offset-2 outline-(--agent) motion-safe:animate-float-in',
    badge:
      'pointer-events-auto absolute flex -translate-x-full -translate-y-[calc(100%+4px)] cursor-pointer items-center gap-1 rounded-full bg-(--agent) py-0.5 pr-2 pl-1.5 text-xs font-medium whitespace-nowrap text-white shadow transition-[filter] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-panel-focus motion-safe:animate-float-in',
    icon: 'size-3 shrink-0'
  }
})
