import { tv } from 'tailwind-variants'

/**
 * The welcome as a guide docked beside its own design tab: the questions on the right, where an
 * inspector sits, and the answers drawn on the canvas next to them. The MCP screen takes a wider
 * guide.
 */
export const welcomeScreen = tv({
  slots: {
    root: 'fixed top-[60px] right-3 bottom-3 z-[45] flex w-[min(400px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-border bg-float text-surface shadow-[0_24px_64px_-24px_rgb(0_0_0/0.55)] backdrop-blur-[28px] outline-none animate-in fade-in slide-in-from-right-3 duration-300 motion-reduce:animate-none',
    column:
      'flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pt-4 pb-5 animate-in fade-in duration-200 [&_h2]:outline-none',
    mark: 'size-9 overflow-hidden rounded-[10px]',
    title: 'text-[22px] leading-[1.15] font-semibold tracking-[-0.02em] text-balance text-surface',
    intro: 'text-[13px] leading-relaxed text-pretty text-muted',
    frame: 'w-full',
    card: 'flex w-full flex-col gap-5 text-left',
    field: 'flex w-full flex-col gap-2 text-left',
    labelRow: 'flex items-center gap-1.5',
    label: 'text-xs font-medium text-surface',
    info: 'grid size-5 cursor-help place-items-center rounded-full text-muted outline-none transition-colors hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50',
    input:
      'h-10 w-full rounded-lg border border-hairline bg-surface/[0.04] px-3 text-[13px] text-surface transition-[border-color] duration-150 outline-none placeholder:text-muted focus:border-accent',
    hint: 'text-xs text-muted',
    actions: 'flex w-full flex-col gap-2',
    primary: 'h-10 flex-1 gap-2 rounded-lg px-4 text-[13px] font-semibold whitespace-nowrap',
    secondary: 'h-10 gap-2 rounded-lg px-4 text-[13px] font-semibold whitespace-nowrap',
    stack: 'flex w-full flex-col gap-2',
    stacked: 'w-full flex-none',
    skip: 'h-7 px-0 text-xs text-muted hover:text-surface',
    sound:
      'ml-auto grid size-7 cursor-pointer place-items-center rounded-md text-muted transition-colors outline-none hover:bg-surface/[0.06] hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50',
    top: 'flex items-center justify-between gap-3 border-b border-hairline px-5 py-3',
    footer: 'flex items-center gap-3 border-t border-hairline px-5 py-3',
    progress: 'flex items-center gap-1',
    progressDot:
      'h-1 w-5 rounded-full bg-surface/15 transition-colors duration-300 data-[done=true]:bg-surface motion-reduce:transition-none',
    group: 'flex w-full flex-col gap-2 text-left',
    chips: 'flex flex-wrap gap-1.5',
    chip: 'h-7 cursor-pointer rounded-md bg-surface/[0.06] px-2.5 text-xs text-surface transition-colors outline-none hover:bg-surface/10 focus-visible:ring-2 focus-visible:ring-accent/50 data-[selected=true]:bg-surface data-[selected=true]:text-canvas',
    choices: 'grid w-full grid-cols-2 gap-1.5',
    choice:
      'flex cursor-pointer flex-col gap-0.5 rounded-lg bg-surface/[0.05] px-3 py-2.5 text-left transition-colors outline-none hover:bg-surface/[0.09] focus-visible:ring-2 focus-visible:ring-accent/50 data-[selected=true]:bg-surface/[0.14] data-[selected=true]:shadow-[inset_0_0_0_1px_var(--color-surface)]',
    choiceTitle: 'text-xs font-semibold text-surface',
    choiceHint: 'text-[11px] leading-snug text-muted',
    fields: 'grid w-full grid-cols-2 gap-2',
    nav: 'mt-auto flex w-full flex-wrap items-center gap-2 pt-2',
    agents: 'flex w-full flex-col overflow-hidden rounded-xl border border-hairline bg-group',
    agent: 'flex items-center gap-3 border-hairline px-3 py-2.5 not-first:border-t',
    agentDot:
      'size-2 shrink-0 rounded-full bg-surface/20 data-[state=ready]:bg-accent data-[state=setup]:bg-accent/60 data-[state=looking]:animate-pulse',
    agentLogo: 'size-[18px] shrink-0',
    agentName: 'text-[13px] font-medium text-surface',
    agentStatus: 'ml-auto text-xs text-muted'
  },
  variants: {
    step: {
      start: {},
      claude: { root: 'w-[min(640px,calc(100vw-24px))]' }
    }
  }
})

/** The welcome's opening, over everything: the night sky and the mark assembling in its middle. */
export const welcomeIntro = tv({
  slots: {
    cover: 'fixed inset-0 z-[60] isolate grid place-items-center overflow-hidden bg-[#05070F]',
    root: 'fixed inset-0 z-[60] isolate grid cursor-default place-items-center overflow-hidden bg-[#05070F] text-white',
    stage: 'relative z-10 flex flex-col items-center gap-7',
    mark: 'size-[148px] overflow-visible',
    word: 'font-display text-[44px] leading-none font-semibold text-[#EFEFEC]'
  }
})
