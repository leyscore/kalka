import { tv } from 'tailwind-variants'

/**
 * What the agent is up to. `offline` is an agent with no model to answer: nothing is connected yet.
 * `stopped` is one whose last reply failed.
 */
export type AgentBannerState = 'ready' | 'working' | 'waiting' | 'offline' | 'stopped'

/** The agent on the welcome's strip of sky: its pixel creature in a glass tile, its name, its work. */
export const chatSkyTheme = tv({
  slots: {
    agent: 'relative flex items-center gap-[11px] px-3.5 pt-1.5 pb-4',
    tile: 'grid size-[42px] shrink-0 place-items-center rounded-xl border border-(--chat-tile-edge) glass shadow-(--chat-tile-shadow)',
    creature: 'size-[26px] motion-safe:data-[state=working]:animate-creature-bob',
    text: 'flex min-w-0 flex-col gap-px',
    name: 'truncate font-display text-[17px] leading-[1.15] font-semibold tracking-[-0.01em] text-surface',
    status: 'flex min-w-0 items-center gap-1.5 text-2xs text-label',
    dot: 'size-1.5 shrink-0 rounded-full bg-success data-[state=offline]:bg-muted data-[state=stopped]:bg-error data-[state=waiting]:bg-warning-action data-[state=working]:bg-link',
    statusText: 'truncate',
    progress: 'absolute inset-x-3.5 bottom-2 h-[3px] overflow-hidden rounded-full bg-surface/10',
    liquid:
      'block h-full w-full origin-left scale-x-[0.45] rounded-full bg-linear-to-r from-accent to-link motion-safe:animate-liquid-breathe'
  }
})
