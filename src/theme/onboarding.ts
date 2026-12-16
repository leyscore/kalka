import { tv } from 'tailwind-variants'

/**
 * The welcome, full screen: the illustration on the left, the question on the right with its
 * progress, its choices and one action. On a narrow window the illustration steps aside.
 */
export const welcomeScreen = tv({
  slots: {
    root: 'fixed inset-0 z-[45] grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] bg-canvas p-3 text-surface outline-none animate-in fade-in duration-300 max-md:grid-cols-1 motion-reduce:animate-none',
    column:
      'flex min-h-0 flex-col gap-7 overflow-y-auto px-[clamp(24px,5vw,72px)] pt-10 pb-6 animate-in fade-in slide-in-from-bottom-1 duration-300 motion-reduce:animate-none [&_h2]:outline-none',
    top: 'flex items-center gap-4',
    progress: 'flex w-28 items-center gap-1.5',
    progressStep:
      'h-[3px] flex-1 rounded-full bg-surface/15 transition-colors duration-300 data-[done=true]:bg-accent motion-reduce:transition-none',
    progressText: 'text-xs whitespace-nowrap text-muted tabular-nums',
    skip: 'ml-auto h-8 cursor-pointer rounded-full px-3 text-xs whitespace-nowrap text-muted transition-colors outline-none hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50',
    heading: 'flex flex-col gap-3',
    title:
      'font-display text-[clamp(28px,2.7vw,38px)] leading-[1.05] font-bold tracking-[-0.025em] text-balance text-surface',
    intro: 'max-w-[460px] text-[15px] leading-relaxed text-pretty text-muted',
    field: 'flex flex-col gap-2',
    label: 'text-[13px] font-medium text-surface',
    input:
      'h-12 w-full rounded-xl bg-surface/[0.04] px-4 text-base text-surface shadow-[inset_0_0_0_1.5px_var(--color-hairline)] transition-shadow outline-none placeholder:text-muted focus:shadow-[inset_0_0_0_1.5px_var(--color-accent)]',
    hint: 'text-xs leading-relaxed text-muted',
    group: 'flex flex-col gap-3',
    tiles: 'grid max-w-[560px] grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2',
    tile: 'relative flex h-[84px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl bg-surface/[0.04] text-[13px] font-medium text-muted shadow-[inset_0_0_0_1.5px_var(--color-hairline)] transition-colors outline-none hover:bg-surface/[0.07] hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50 data-[selected=true]:bg-accent/10 data-[selected=true]:text-surface data-[selected=true]:shadow-[inset_0_0_0_1.5px_var(--color-accent)]',
    tileIcon: 'size-6',
    check: 'grid size-5 shrink-0 place-items-center rounded-full bg-accent text-white',
    tileCheck: 'absolute top-2 right-2',
    chips: 'flex flex-wrap gap-2',
    chip: 'h-9 cursor-pointer rounded-full bg-surface/[0.06] px-4 text-[13px] text-surface transition-colors outline-none hover:bg-surface/10 focus-visible:ring-2 focus-visible:ring-accent/50 data-[selected=true]:bg-accent data-[selected=true]:text-white',
    options: 'flex max-w-[560px] flex-col gap-2.5',
    option:
      'flex w-full items-center gap-3.5 rounded-xl bg-surface/[0.04] px-4 py-3.5 text-left shadow-[inset_0_0_0_1.5px_var(--color-hairline)] transition-colors outline-none data-[dim=true]:opacity-55 data-[selected=true]:bg-accent/10 data-[selected=true]:shadow-[inset_0_0_0_1.5px_var(--color-accent)] [&[role=radio]]:cursor-pointer [&[role=radio]]:hover:bg-surface/[0.07] focus-visible:ring-2 focus-visible:ring-accent/50',
    optionLogo: 'size-7 shrink-0',
    optionText: 'flex min-w-0 flex-1 flex-col gap-0.5',
    optionTitle: 'flex items-center gap-2 text-sm font-semibold text-surface',
    optionHint: 'text-[12.5px] text-muted',
    optionMeta: 'shrink-0 font-mono text-xs text-muted',
    badge: 'rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-link',
    radio:
      'size-5 shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_var(--color-hairline)] data-[selected=true]:grid data-[selected=true]:place-items-center data-[selected=true]:bg-accent data-[selected=true]:text-white data-[selected=true]:shadow-none',
    connect:
      'h-8 shrink-0 cursor-pointer rounded-full bg-surface/[0.08] px-3.5 text-[12.5px] font-medium text-surface transition-colors outline-none hover:bg-surface/[0.14] focus-visible:ring-2 focus-visible:ring-accent/50',
    status: 'shrink-0 text-xs text-muted',
    found:
      'flex max-w-[560px] items-center gap-3.5 rounded-xl bg-success/10 px-4 py-4 shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-success)_45%,transparent)]',
    foundIcon: 'grid size-8 shrink-0 place-items-center rounded-lg bg-surface/[0.08] text-surface',
    foundCheck: 'grid size-5 shrink-0 place-items-center rounded-full bg-success text-canvas',
    tryIt:
      'flex max-w-[560px] items-center gap-3 rounded-xl bg-surface/[0.04] px-4 py-3.5 text-[13px] text-muted shadow-[inset_0_0_0_1.5px_var(--color-hairline)]',
    key: 'rounded-md bg-surface/10 px-2.5 py-1 text-xs font-medium text-surface shadow-[inset_0_-2px_0_rgb(0_0_0/0.35)]',
    link: 'w-fit cursor-pointer text-[13px] text-link underline-offset-4 outline-none hover:underline focus-visible:underline',
    /** The form's dark side, spreading over the whole window for the ready screen. */
    cover: 'absolute inset-0 z-20 grid place-items-center bg-canvas',
    done: 'flex flex-col items-center justify-center gap-6 text-center animate-in fade-in zoom-in-95 delay-300 duration-500 fill-mode-backwards motion-reduce:animate-none [&_h2]:outline-none',
    columnLeave: 'relative z-30 transition-opacity duration-300 motion-reduce:transition-none',
    columnGone: 'opacity-0',
    doneMark: 'size-14',
    doneTitle:
      'font-display text-[clamp(28px,2.7vw,38px)] leading-[1.05] font-bold tracking-[-0.025em] text-surface',
    nav: 'flex max-w-[560px] items-center gap-2 pt-2 data-[bottom=true]:mt-auto',
    back: 'grid size-10 cursor-pointer place-items-center rounded-full bg-surface/[0.07] text-surface transition-colors outline-none hover:bg-surface/[0.12] focus-visible:ring-2 focus-visible:ring-accent/50',
    later:
      'ml-auto h-10 cursor-pointer rounded-full px-4 text-sm text-muted transition-colors outline-none hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50',
    primary:
      'h-10 cursor-pointer data-[alone=true]:ml-auto rounded-full bg-surface px-5 text-sm font-semibold whitespace-nowrap text-canvas transition-opacity outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
    claude: 'flex flex-col gap-4'
  }
})

/**
 * The welcome's illustration: pieces of the app on the kalka.design sky. Everything is placed in
 * a stage of fixed proportions, centred, so the pieces keep their arrangement at any size.
 */
export const welcomeScene = tv({
  slots: {
    root: 'relative isolate min-h-0 overflow-hidden rounded-2xl bg-linear-to-b from-[#071B6B] via-[#2F5BEA] to-[#CFDCFC] max-md:hidden',
    brand:
      'absolute top-5 left-6 z-10 flex items-center gap-2 text-[15px] font-semibold text-white',
    brandMark: 'h-5 w-auto',
    window:
      'absolute top-[11%] left-[4%] flex h-[92%] w-[1240px] overflow-hidden rounded-tl-2xl border border-r-0 border-b-0 border-border bg-canvas shadow-[0_30px_80px_rgb(2_8_42/0.45)] animate-in fade-in slide-in-from-bottom-2 duration-500 motion-reduce:animate-none',
    panel: 'flex w-[340px] shrink-0 flex-col border-r border-border bg-panel',
    messages: 'flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-hidden px-3 py-4',
    canvas: 'flex min-w-0 flex-1 flex-col gap-1.5 overflow-hidden px-8 pt-8',
    frameName: 'text-[11px] text-muted',
    /** The demo board at half its size, as a zoomed-out canvas shows it. */
    stage:
      'relative w-fit shrink-0 origin-top-left transition-transform duration-[1400ms] ease-[cubic-bezier(0.65,0,0.35,1)] motion-reduce:transition-none',
    /** The demo board at less than half its size, as a zoomed-out canvas shows it. */
    page: 'w-fit overflow-hidden rounded-sm shadow-[0_1px_3px_rgb(0_0_0/0.25)] [zoom:0.4]',
    cursors: 'pointer-events-none absolute inset-0',
    cursor:
      'absolute top-0 left-0 flex flex-col items-start gap-0.5 drop-shadow-[0_6px_14px_rgb(0_0_0/0.25)] transition-transform duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
    arrow:
      'ml-0.5 mt-0.5 size-[15px] [filter:drop-shadow(0_0_0.8px_#fff)_drop-shadow(0_0_0.8px_#fff)_drop-shadow(0_0_0.6px_#fff)]',
    arrowFill: 'block size-full bg-(--cursor) [clip-path:polygon(0_0,97%_48%,54%_59%,34%_100%)]',
    tag: 'ml-3 flex items-center gap-1 rounded-[7px] bg-(--cursor) px-[7px] py-1 text-[11px] leading-none font-medium whitespace-nowrap text-white',
    canvasTop: 'flex items-center gap-3'
  }
})

/** The welcome's opening film, over everything, on the night its first frame opens with. */
export const welcomeIntro = tv({
  slots: {
    cover: 'fixed inset-0 z-[60] bg-[#171B3E]',
    root: 'fixed inset-0 z-[60] isolate cursor-default overflow-hidden bg-[#171B3E] will-change-transform',
    film: 'absolute inset-0 size-full object-cover'
  }
})
