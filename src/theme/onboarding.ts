import { tv } from 'tailwind-variants'

/**
 * The welcome, full screen: the illustration on the left, the question on the right with its
 * progress, its choices and one action. On a narrow window the illustration steps aside.
 */
export const welcomeScreen = tv({
  slots: {
    root: 'fixed inset-0 z-[45] grid data-[leaving=true]:bg-transparent grid-cols-[minmax(0,2fr)_minmax(0,1fr)] bg-panel p-3 text-surface outline-none animate-in fade-in duration-300 max-md:grid-cols-1 motion-reduce:animate-none',
    column:
      'flex min-h-0 flex-col gap-[clamp(16px,3.2vh,28px)] overflow-y-auto px-[clamp(24px,5vw,72px)] pt-[clamp(20px,5vh,40px)] pb-6 animate-in fade-in duration-500 ease-out motion-reduce:animate-none [&_h2]:outline-none',
    top: 'flex items-center gap-4',
    progress: 'flex w-28 items-center gap-1.5',
    progressStep:
      'h-[3px] flex-1 rounded-full bg-surface/15 transition-colors duration-300 data-[done=true]:bg-accent motion-reduce:transition-none',
    progressText: 'text-xs whitespace-nowrap text-muted tabular-nums',
    skip: 'ml-auto h-8 cursor-pointer rounded-full px-3 text-xs whitespace-nowrap text-muted transition-colors outline-none hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50',
    heading: 'flex flex-col gap-3',
    title:
      'font-display text-[clamp(26px,2.3vw,32px)] leading-[1.1] font-bold tracking-[-0.02em] text-balance text-surface',
    /** Said again by the scene beside it, so short windows can do without it. */
    shortIntro: '[@media(max-height:780px)]:hidden',
    intro: 'max-w-[460px] text-sm leading-relaxed text-pretty text-muted',
    field: 'flex flex-col gap-2',
    label: 'text-[13px] font-medium text-surface',
    input:
      'h-10 w-full rounded-lg bg-surface/[0.04] px-3.5 text-sm text-surface shadow-[inset_0_0_0_1px_var(--color-separator)] transition-shadow outline-none placeholder:text-muted focus:shadow-[inset_0_0_0_1.5px_var(--color-accent)]',
    hint: 'text-xs leading-relaxed text-muted',
    group: 'flex flex-col gap-3',
    tiles: 'grid max-w-[560px] grid-cols-2 gap-1.5',
    tile: 'relative flex h-10 min-w-0 cursor-pointer items-center gap-2 rounded-lg px-3 text-left leading-tight text-[13px] font-medium text-muted shadow-[inset_0_0_0_1px_var(--color-separator)] transition-colors outline-none hover:bg-surface/[0.07] hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50 data-[selected=true]:bg-accent/15 data-[selected=true]:text-surface data-[selected=true]:shadow-[inset_0_0_0_1px_var(--color-accent)]',
    tileIcon: 'size-[18px] shrink-0',
    check: 'grid size-5 shrink-0 place-items-center rounded-full bg-accent text-white',
    tileCheck: 'size-[18px]',
    chips: 'grid max-w-[560px] grid-cols-2 gap-1.5 data-[columns="3"]:grid-cols-3',
    chip: 'min-h-9 min-w-0 cursor-pointer rounded-lg px-3 py-1.5 text-left leading-tight text-[13px] text-surface shadow-[inset_0_0_0_1px_var(--color-separator)] transition-colors outline-none hover:bg-surface/[0.07] focus-visible:ring-2 focus-visible:ring-accent/50 data-[selected=true]:bg-accent/15 data-[selected=true]:shadow-[inset_0_0_0_1px_var(--color-accent)]',
    /** One rounded group of lines, as in Settings. */
    rows: 'flex max-w-[560px] flex-col divide-y divide-hairline rounded-xl border border-hairline bg-group',
    options:
      'flex max-w-[560px] flex-col divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-group',
    option:
      'flex w-full items-center gap-3.5 px-3.5 py-3 text-left transition-colors outline-none data-[dim=true]:opacity-55 [&[role=radio]]:data-[selected=true]:bg-accent/10 [&[role=radio]]:cursor-pointer [&[role=radio]]:hover:bg-surface/[0.07] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50',
    /** A connection that works: a dot and a word, as in Settings. */
    works: 'flex shrink-0 items-center gap-1.5 text-xs text-success',
    worksDot: 'size-1.5 rounded-full bg-current',
    optionLogo: 'size-7 shrink-0',
    optionText: 'flex min-w-0 flex-1 flex-col gap-0.5',
    optionTitle: 'flex items-center gap-2 text-[13px] font-medium text-surface',
    optionHint: 'text-xs text-muted',
    optionMeta: 'shrink-0 font-mono text-xs text-muted',
    badge: 'rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-link',
    radio:
      'size-5 shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_var(--color-hairline)] data-[selected=true]:grid data-[selected=true]:place-items-center data-[selected=true]:bg-accent data-[selected=true]:text-white data-[selected=true]:shadow-none',
    connect:
      'h-8 shrink-0 cursor-pointer rounded-lg border border-separator px-3 text-xs font-medium text-surface transition-colors outline-none hover:bg-surface/[0.14] focus-visible:ring-2 focus-visible:ring-accent/50',
    status: 'shrink-0 text-xs text-muted',
    found:
      'flex max-w-[560px] items-center gap-3.5 rounded-xl bg-success/10 px-4 py-4 shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-success)_45%,transparent)]',
    foundIcon: 'grid size-8 shrink-0 place-items-center rounded-lg bg-surface/[0.08] text-surface',
    foundCheck: 'grid size-5 shrink-0 place-items-center rounded-full bg-success text-canvas',
    tryIt:
      'flex max-w-[560px] items-center gap-3 rounded-xl bg-surface/[0.04] px-4 py-3.5 text-[13px] text-muted shadow-[inset_0_0_0_1.5px_var(--color-hairline)]',
    key: 'rounded-md bg-surface/10 px-2.5 py-1 text-xs font-medium text-surface shadow-[inset_0_-2px_0_rgb(0_0_0/0.35)]',
    links: 'flex flex-wrap gap-5',
    link: 'w-fit cursor-pointer text-[13px] text-link underline-offset-4 outline-none hover:underline focus-visible:underline',
    /** The form's dark side, spreading over the whole window for the ready screen. */
    columnLeave: 'relative z-30 transition-opacity duration-300 motion-reduce:transition-none',
    columnGone: 'opacity-0',
    nav: 'flex max-w-[560px] items-center gap-2 pt-2 data-[bottom=true]:mt-auto',
    back: 'grid size-9 cursor-pointer place-items-center rounded-lg text-surface transition-colors outline-none hover:bg-surface/[0.12] focus-visible:ring-2 focus-visible:ring-accent/50',
    later:
      'ml-auto h-9 cursor-pointer rounded-lg border border-separator bg-panel-field px-3.5 text-[13px] font-medium text-surface transition-colors outline-none hover:bg-panel-field-hover focus-visible:ring-2 focus-visible:ring-accent/50',
    primary:
      'h-9 cursor-pointer data-[alone=true]:ml-auto rounded-lg bg-accent px-3.5 text-[13px] font-medium whitespace-nowrap text-white transition-opacity outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-panel',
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

/** The welcome's last screen: a dark wedge between two sides in the panels' tone. */
export const welcomeReady = tv({
  slots: {
    root: 'absolute inset-0 z-20 overflow-hidden bg-canvas [&_h2]:outline-none',
    side: 'absolute inset-0 bg-panel data-[side=left]:[clip-path:polygon(0_0,50%_100%,0_100%)] data-[side=right]:[clip-path:polygon(100%_0,100%_100%,50%_100%)]',
    line: 'absolute top-0 h-px overflow-hidden bg-surface/20 shadow-[0_0_6px_color-mix(in_srgb,var(--color-surface)_25%,transparent)] data-[side=left]:left-0 data-[side=left]:origin-left data-[side=right]:right-0 data-[side=right]:origin-right',
    light:
      'absolute inset-0 bg-linear-to-r from-transparent via-surface to-transparent bg-size-[30%_100%] bg-no-repeat motion-reduce:hidden',
    content:
      'absolute top-[30%] left-1/2 flex -translate-x-1/2 flex-col items-center gap-6 text-center',
    mark: 'size-14',
    title:
      'font-display text-[clamp(30px,3.3vw,44px)] leading-[1.05] font-bold tracking-[-0.025em] text-balance text-surface',
    text: 'max-w-[380px] text-[15px] leading-relaxed text-pretty text-muted',
    start:
      'h-9 cursor-pointer rounded-lg bg-accent px-4 text-[13px] font-medium whitespace-nowrap text-white transition-opacity outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas'
  }
})

/** Screens an agent found, in the welcome's illustration. Their inks are the drawings' own. */
export const welcomeFound = tv({
  slots: {
    root: 'grid shrink-0 grid-cols-2 gap-2 animate-in fade-in slide-in-from-bottom-2 duration-500 motion-reduce:animate-none',
    screen:
      'flex h-28 flex-col gap-2 overflow-hidden rounded-lg p-3 ring-2 ring-transparent transition-shadow duration-300 data-[chosen=true]:ring-accent',
    bar: 'h-1.5 w-3/5 shrink-0 rounded-full bg-[#1F2421]',
    short: 'w-2/5 opacity-40',
    calendar: 'bg-white',
    days: 'grid grid-cols-7 gap-1',
    day: 'aspect-square rounded-full bg-[#E4E7F2] data-[picked=true]:bg-[#2F5BEA]',
    photo: 'bg-[#1D2320] p-0 pb-3 [&>span:last-child]:mx-3 [&>span:last-child]:bg-white/80',
    picture: 'min-h-0 flex-1 bg-[#C89B61]',
    list: 'bg-[#F3EDE4]',
    row: 'flex items-center gap-2 rounded-md bg-white p-1.5',
    thumb: 'size-4 shrink-0 rounded bg-[#8A9F82]',
    done: 'justify-end bg-[#D7E4D0]',
    tick: 'mb-auto size-6 rounded-full bg-[#2F4A35]'
  }
})
