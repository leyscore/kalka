import { tv } from 'tailwind-variants'

/**
 * The welcome, full screen: the illustration on the left, the question on the right with its
 * progress, its choices and one action. On a narrow window the illustration steps aside.
 */
export const welcomeScreen = tv({
  slots: {
    root: 'fixed inset-0 z-[45] grid data-[leaving=true]:bg-transparent grid-cols-[minmax(0,2fr)_minmax(400px,1fr)] bg-page p-2.5 text-surface outline-none animate-in fade-in duration-300 max-md:grid-cols-1 motion-reduce:animate-none',
    column:
      'flex min-h-0 flex-col gap-[clamp(16px,2.9vh,26px)] overflow-y-auto px-[clamp(24px,2.8vw,56px)] pt-[clamp(18px,3.3vh,30px)] pb-3 [&>*]:shrink-0 animate-in fade-in duration-500 ease-out motion-reduce:animate-none [&_h2]:outline-none',
    top: 'mb-[clamp(0px,2vh,18px)] flex items-center gap-3.5',
    progress: 'flex w-28 shrink-0 items-center gap-1.5',
    progressStep:
      'h-[3px] flex-1 rounded-full bg-surface/15 transition-colors duration-300 data-[done=true]:bg-panel-focus motion-reduce:transition-none',
    progressText: 'text-[13px] whitespace-nowrap text-muted tabular-nums',
    skip: 'ml-auto h-8 cursor-pointer rounded-lg px-2.5 text-[13px] whitespace-nowrap text-muted transition-colors outline-none hover:bg-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50',
    heading: 'flex flex-col gap-3',
    title:
      'font-display text-[clamp(26px,2.3vw,32px)] leading-[1.1] font-bold tracking-[-0.02em] text-balance text-surface',
    /** Said again by the scene beside it, so short windows can do without it. */
    shortIntro: '[@media(max-height:780px)]:hidden',
    intro: 'max-w-[460px] text-[15px] leading-relaxed text-pretty text-muted',
    field: 'flex flex-col gap-2',
    label: 'text-sm font-medium text-surface',
    input:
      'h-[42px] w-full rounded-lg bg-group px-3.5 text-[15px] text-surface shadow-[inset_0_0_0_1px_var(--color-separator)] transition-shadow outline-none placeholder:text-muted focus:shadow-[inset_0_0_0_1.5px_var(--color-accent)]',
    hint: 'text-[13px] leading-relaxed text-muted',
    group: 'flex flex-col gap-3',
    chips: 'grid max-w-[560px] grid-cols-2 gap-1.5 data-[columns="3"]:grid-cols-3',
    chip: 'min-h-[38px] min-w-0 cursor-pointer rounded-lg px-3 py-1.5 text-left leading-tight hyphens-auto text-sm text-surface shadow-[inset_0_0_0_1px_var(--color-separator)] transition-colors outline-none hover:bg-surface/[0.07] focus-visible:ring-2 focus-visible:ring-accent/50 data-[selected=true]:bg-accent/15 data-[selected=true]:shadow-[inset_0_0_0_1px_var(--color-accent)]',
    /** One rounded group of lines, as in Settings. */
    rows: 'flex max-w-[560px] flex-col divide-y divide-hairline rounded-xl border border-hairline bg-group',
    options:
      'flex max-w-[560px] flex-col divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-group',
    option:
      'flex w-full items-center gap-3.5 px-3.5 py-3 text-left transition-colors outline-none data-[dim=true]:opacity-55 [&[role=radio]]:data-[selected=true]:bg-accent/10 [&[role=radio]]:cursor-pointer [&[role=radio]]:hover:bg-surface/[0.07] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50',
    /** A connection that works: a dot and a word, as in Settings. */
    works: 'flex shrink-0 items-center gap-1.5 text-[13px] text-success',
    worksDot: 'size-1.5 rounded-full bg-current',
    optionLogo: 'size-7 shrink-0',
    optionText: 'flex min-w-0 flex-1 flex-col gap-0.5',
    optionTitle: 'flex items-center gap-2 text-sm font-medium text-surface',
    optionHint: 'text-[13px] text-muted',
    optionMeta: 'shrink-0 font-mono text-[13px] text-muted',
    badge: 'rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-link',
    radio:
      'size-5 shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_var(--color-hairline)] data-[selected=true]:grid data-[selected=true]:place-items-center data-[selected=true]:bg-accent data-[selected=true]:text-white data-[selected=true]:shadow-none',
    connect:
      'h-8 shrink-0 cursor-pointer rounded-lg border border-separator px-3 text-[13px] font-medium text-surface transition-colors outline-none hover:bg-surface/[0.14] focus-visible:ring-2 focus-visible:ring-accent/50',
    status: 'shrink-0 text-[13px] text-muted',
    optionIcon:
      'grid size-[34px] shrink-0 place-items-center rounded-lg bg-surface/[0.08] text-surface',
    tryIt: 'flex max-w-[560px] items-center gap-3 text-sm text-muted',
    key: 'shrink-0 rounded-md border border-separator bg-panel-field px-2.5 py-1 text-[13px] font-medium text-surface',
    links: 'flex flex-wrap gap-5',
    link: 'w-fit cursor-pointer text-sm text-link underline-offset-4 outline-none hover:underline focus-visible:underline',
    /** The form's dark side, spreading over the whole window for the ready screen. */
    columnLeave: 'relative z-30 transition-opacity duration-300 motion-reduce:transition-none',
    columnGone: 'opacity-0',
    nav: 'flex max-w-[560px] items-center gap-2 pt-2 data-[bottom=true]:mt-auto',
    back: 'grid size-9 cursor-pointer place-items-center rounded-lg text-surface transition-colors outline-none hover:bg-surface/[0.12] focus-visible:ring-2 focus-visible:ring-accent/50',
    later:
      'ml-auto h-9 cursor-pointer rounded-lg border border-separator bg-panel-field px-3.5 text-sm font-medium text-surface transition-colors outline-none hover:bg-panel-field-hover focus-visible:ring-2 focus-visible:ring-accent/50',
    primary:
      'h-9 cursor-pointer data-[alone=true]:ml-auto rounded-lg bg-accent px-3.5 text-sm font-medium whitespace-nowrap text-white transition-opacity outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-panel',
    claude: 'flex flex-col gap-4'
  }
})

/**
 * The welcome's illustration: a corner of the app on the kalka.design sky, a calm conversation
 * beside the canvas. The canvas shows its page smaller or larger as the picture has room.
 */
export const welcomeScene = tv({
  slots: {
    root: 'relative isolate min-h-0 overflow-hidden rounded-2xl bg-linear-to-b from-[#071B6B] via-[#2F5BEA] via-58% to-[#CFDCFC] max-md:hidden',
    brand:
      'absolute top-5 left-6 z-10 flex items-center gap-2 text-[15px] font-semibold text-white',
    brandMark: 'h-5 w-auto',
    window:
      'absolute top-[clamp(56px,9.5%,96px)] right-0 bottom-0 left-[clamp(24px,5%,44px)] flex overflow-hidden rounded-tl-2xl bg-canvas shadow-[0_24px_60px_rgb(2_8_42/0.38)] animate-in fade-in slide-in-from-bottom-2 duration-500 motion-reduce:animate-none',
    panel:
      'flex w-[318px] shrink-0 flex-col border-r border-hairline bg-panel px-1 pb-1 text-sm leading-normal text-surface',
    agent: 'flex shrink-0 items-center gap-2.5 px-2.5 pt-3 font-semibold',
    creature: 'size-[26px] text-[#D97757]',
    agentName: 'min-w-0 flex-1 truncate',
    agentTool: 'size-4 shrink-0',
    messages: 'flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-hidden px-2.5 pt-4 pb-1',
    line: 'shrink-0 animate-in fade-in slide-in-from-bottom-1 duration-300 data-[own=true]:ml-[34px] data-[own=true]:self-end data-[own=true]:rounded-xl data-[own=true]:bg-surface/[0.12] data-[own=true]:px-3 data-[own=true]:py-2 motion-reduce:animate-none',
    crew: 'flex shrink-0 flex-col gap-0.5',
    member: 'flex items-center gap-2.5 rounded-[9px] p-2 first:bg-surface/[0.12]',
    memberLogo: 'size-5 shrink-0',
    memberName: 'min-w-0 flex-1 truncate font-medium',
    memberNote: 'shrink-0 text-[13px] text-muted',
    fieldTool: 'mx-1 size-4 text-surface',
    model: 'px-1 text-xs font-medium whitespace-nowrap text-surface',
    /** What the field hears: green as sound going in, over the field's own line. */
    heard: 'flex w-full min-w-0 flex-col gap-2 px-3 pt-3',
    heardWords: 'text-xs text-surface',
    sound: 'flex h-8 items-center gap-[3px]',
    soundBar:
      'min-w-0 flex-1 rounded-[2px] bg-[#3FA873] motion-safe:animate-dictate-wave motion-reduce:animate-none',
    canvas: '@container min-w-0 flex-1 overflow-hidden',
    stage:
      'px-11 pt-7 [--stage:0.66] [zoom:var(--stage)] @min-[400px]:[--stage:0.82] @min-[520px]:[--stage:1] @min-[860px]:[--stage:1.2] @min-[1200px]:[--stage:1.5]',
    frameName: 'mb-2 block text-xs text-muted [zoom:calc(1/var(--stage))]',
    page: 'relative w-[640px]',
    cursor:
      'pointer-events-none absolute top-0 left-0 flex flex-col items-start drop-shadow-[0_6px_14px_rgb(0_0_0/0.25)] transition-transform duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
    /** People and agents keep their size whatever the page's, as on the canvas. */
    pointer: 'flex flex-col items-start gap-0.5 [zoom:calc(1/var(--stage))]',
    arrow:
      'ml-0.5 mt-0.5 size-[15px] [filter:drop-shadow(0_0_0.8px_#fff)_drop-shadow(0_0_0.8px_#fff)_drop-shadow(0_0_0.6px_#fff)]',
    arrowFill: 'block size-full bg-(--cursor) [clip-path:polygon(0_0,97%_48%,54%_59%,34%_100%)]',
    tag: 'ml-3 flex items-center gap-1 rounded-[7px] bg-(--cursor) px-2 py-1 text-xs leading-none font-medium whitespace-nowrap text-white'
  }
})

/** The furniture workshop's home page, in the welcome's illustration. Its inks are its own. */
export const welcomeSite = tv({
  slots: {
    root: 'bg-[#FFFDF8] text-[#22271F]',
    section:
      'transition-[opacity,translate] duration-500 ease-out data-[on=false]:-translate-y-1.5 data-[on=false]:opacity-0 motion-reduce:transition-none',
    nav: 'flex items-center gap-5 px-7 py-[18px] text-[13px]',
    name: 'flex-1 text-[15px] font-bold',
    hero: 'px-7 pt-10 pb-8',
    title:
      'max-w-[480px] font-display text-[44px] leading-[1.04] font-semibold tracking-[-0.03em] text-balance transition-colors duration-700 data-[green=true]:text-[#2E7D4A] motion-reduce:transition-none',
    button:
      'mt-[22px] inline-block rounded-md bg-[#2F4A35] px-[18px] py-[11px] text-[13px] leading-tight text-white',
    photos: 'group/photos flex gap-3 px-7 pb-7',
    photo:
      'flex h-[190px] min-w-0 flex-1 items-end justify-center overflow-hidden transition-[flex-grow,height] duration-[900ms] ease-[cubic-bezier(0.65,0,0.35,1)] group-data-[enlarged=true]/photos:h-[250px] data-[photo=chair]:bg-[#E4D3B8] data-[photo=chair]:text-[#A87B45] data-[photo=shelf]:bg-[#8B9B7E] data-[photo=shelf]:text-[#4C5B42] data-[photo=table]:grow-[2] data-[photo=table]:bg-[#C79A62] data-[photo=table]:text-[#6E4A22] group-data-[enlarged=true]/photos:data-[photo=table]:grow-[5] motion-reduce:transition-none',
    piece: 'h-4/5 w-full bg-current mask-(--piece) mask-contain mask-bottom mask-no-repeat',
    band: 'min-h-[620px] bg-[#EFE9DC] px-7 py-9',
    note: 'max-w-[420px] font-display text-[22px] leading-snug font-medium tracking-[-0.015em]'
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
    side: 'absolute inset-0 bg-page data-[side=left]:[clip-path:polygon(0_0,50%_100%,0_100%)] data-[side=right]:[clip-path:polygon(100%_0,100%_100%,50%_100%)]',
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
      'h-9 cursor-pointer rounded-lg bg-accent px-4 text-sm font-medium whitespace-nowrap text-white transition-opacity outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas'
  }
})

/** Screens an agent found, in the welcome's illustration. Their inks are the drawings' own. */
export const welcomeFound = tv({
  slots: {
    root: 'grid shrink-0 grid-cols-2 gap-2 p-1 animate-in fade-in slide-in-from-bottom-2 duration-500 motion-reduce:animate-none',
    screen:
      'flex h-[124px] flex-col gap-2 overflow-hidden rounded-[9px] p-2.5 text-[#22271F] outline-2 outline-offset-2 outline-transparent transition-[outline-color] duration-300 data-[chosen=true]:outline-panel-focus',
    clock: 'shrink-0 text-[7px] leading-none font-bold',
    bar: 'h-[5px] w-3/5 shrink-0 rounded-[2px] bg-[#22271F]',
    short: 'h-1 w-2/5 opacity-30',
    light: 'w-3/4 bg-white',
    green: 'h-1 w-[70%] bg-[#2F4A35]',
    calendar: 'bg-white',
    days: 'grid grid-cols-7 gap-[3px]',
    day: 'aspect-square rounded-full bg-[#E6E9F2] data-[picked=true]:bg-[#2F5BEA]',
    photo: 'bg-[#15191D] text-white',
    picture: '-mx-2.5 min-h-0 flex-1 bg-[#C79A62]',
    list: 'bg-[#F3EFE6]',
    row: 'flex items-center gap-1.5 rounded-lg bg-white p-1.5',
    thumb: 'size-6 shrink-0 rounded-md data-[ink=oak]:bg-[#C79A62] data-[ink=sage]:bg-[#8B9B7E]',
    lines: 'flex min-w-0 flex-1 flex-col gap-1',
    done: 'bg-[#D5E3CF]',
    booked:
      'mt-auto font-display text-[20px] leading-none font-semibold break-words first-letter:uppercase'
  }
})
