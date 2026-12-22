import { tv } from 'tailwind-variants'

/**
 * The welcome, full screen: the conversation with Pebble on the left, one question at a time in
 * the middle of its room, and what they draw on the right. On a narrow window the picture steps
 * aside.
 */
export const welcomeScreen = tv({
  slots: {
    root: 'fixed inset-0 z-[45] grid grid-cols-[minmax(0,1.24fr)_minmax(0,1fr)] bg-page p-2.5 text-surface outline-none animate-in fade-in duration-300 max-md:grid-cols-1 motion-reduce:animate-none',
    column:
      'flex min-h-0 min-w-0 flex-col overflow-y-auto px-[clamp(20px,4.2vw,72px)] pt-5 pb-4 animate-in fade-in slide-in-from-bottom-2 duration-500 ease-out motion-reduce:animate-none [&_h2]:outline-none',
    top: 'flex h-8 shrink-0 items-center',
    progress: 'h-1 w-[170px] overflow-hidden rounded-full bg-surface/15',
    progressFill: 'block h-full rounded-full bg-panel-focus',
    skip: '-mr-2.5 ml-auto h-8 cursor-pointer rounded-lg px-2.5 text-sm whitespace-nowrap text-muted transition-colors outline-none hover:bg-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50',
    turn: 'my-auto flex w-full max-w-[640px] shrink-0 flex-col gap-[22px] self-center py-6',
    said: 'max-w-[80%] self-end rounded-[14px] bg-surface/[0.1] px-4 py-2.5 text-[15px] text-surface',
    question: 'flex gap-[18px]',
    pebble: 'size-[46px] text-[#D97757]',
    words: 'flex min-w-0 flex-col gap-2.5',
    title:
      'font-display text-[clamp(28px,3.1vw,42px)] leading-[1.08] font-semibold tracking-[-0.03em] text-balance text-surface',
    intro: 'max-w-[460px] text-base leading-normal text-pretty text-muted',
    /** Answers line up with Pebble's words. */
    answer: 'flex min-w-0 flex-col gap-4 pl-16 max-sm:pl-0',
    name: 'flex h-[60px] items-center gap-2 rounded-[14px] border-2 border-separator bg-group pr-2 pl-5 transition-colors focus-within:border-accent',
    input:
      'h-full min-w-0 flex-1 bg-transparent text-[19px] text-surface outline-none placeholder:text-muted',
    send: 'grid size-11 shrink-0 cursor-pointer place-items-center rounded-[10px] bg-accent text-white transition-opacity outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-group',
    sendIcon: 'size-5',
    hint: 'text-sm leading-relaxed text-muted',
    chips: 'flex flex-wrap gap-2.5',
    chip: 'min-h-[50px] max-w-full cursor-pointer rounded-[14px] border border-separator bg-group px-5 py-2 text-left text-base leading-tight font-medium text-surface transition-colors outline-none hover:bg-surface/[0.1] focus-visible:ring-2 focus-visible:ring-accent/50 data-[selected=true]:border-accent data-[selected=true]:bg-accent/20',
    /** The chat's own field, at the size of the other answers. */
    composer: 'text-left',
    /** One rounded group of lines, as in Settings. */
    rows: 'flex flex-col divide-y divide-hairline rounded-[14px] border border-hairline bg-group',
    options: 'flex flex-col gap-2.5',
    option:
      'flex min-h-[68px] w-full items-center gap-4 rounded-[14px] border border-separator bg-group px-[18px] py-2.5 text-left transition-colors outline-none data-[dim=true]:opacity-55 [&[role=radio]]:cursor-pointer [&[role=radio]]:hover:bg-surface/[0.1] [&[role=radio]]:data-[selected=true]:border-accent [&[role=radio]]:data-[selected=true]:bg-accent/15 focus-visible:ring-2 focus-visible:ring-accent/50',
    /** A connection that works: a dot and a word, as in Settings. */
    works: 'flex shrink-0 items-center gap-1.5 text-sm text-success',
    worksDot: 'size-1.5 rounded-full bg-current',
    optionLogo: 'size-[30px] shrink-0',
    optionText: 'flex min-w-0 flex-1 flex-col gap-0.5',
    optionTitle: 'flex items-center gap-2 text-base font-medium text-surface',
    optionHint: 'text-sm text-muted',
    optionMeta: 'shrink-0 font-mono text-sm text-muted',
    badge: 'rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-link',
    radio:
      'size-5 shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_var(--color-hairline)] data-[selected=true]:grid data-[selected=true]:place-items-center data-[selected=true]:bg-accent data-[selected=true]:text-white data-[selected=true]:shadow-none',
    connect:
      'h-[38px] shrink-0 cursor-pointer rounded-[10px] bg-accent px-4 text-[15px] font-medium text-white transition-opacity outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-group',
    optionIcon:
      'grid size-[34px] shrink-0 place-items-center rounded-lg bg-surface/[0.08] text-surface',
    tryIt: 'flex items-center gap-3 text-[15px] text-muted',
    key: 'shrink-0 rounded-md border border-separator bg-panel-field px-2.5 py-1 text-sm font-medium text-surface',
    links: 'flex flex-wrap gap-5',
    link: 'w-fit cursor-pointer text-[15px] text-link underline-offset-4 outline-none hover:underline focus-visible:underline',
    nav: 'flex h-11 shrink-0 items-center gap-2',
    back: '-ml-2 mr-auto flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-sm text-muted transition-colors outline-none hover:bg-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50',
    backIcon: 'size-4',
    later:
      'h-11 cursor-pointer rounded-xl px-4 text-[15px] font-medium whitespace-nowrap text-muted transition-colors outline-none hover:bg-hover hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50',
    primary:
      'h-11 cursor-pointer rounded-xl bg-accent px-5 text-[15px] font-medium whitespace-nowrap text-white transition-opacity outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-page'
  }
})

/** The welcome's picture: a page on the kalka.design sky, larger as the picture has room. */
export const welcomeScene = tv({
  slots: {
    root: '@container relative isolate min-h-0 overflow-hidden rounded-2xl bg-linear-to-b from-[#071B6B] via-[#2F5BEA] via-58% to-[#CFDCFC] max-md:hidden',
    stage:
      'absolute top-[clamp(44px,9.5%,96px)] left-[clamp(28px,8%,72px)] overflow-hidden rounded-tl-xl shadow-[0_24px_60px_rgb(2_8_42/0.38)] [--stage:0.82] [zoom:var(--stage)] @min-[480px]:[--stage:0.95] @min-[620px]:[--stage:1.15] @min-[860px]:[--stage:1.5]',
    page: 'relative w-[640px]',
    /** Screens an agent found, over the page's lower corner. */
    found:
      'absolute right-6 bottom-6 w-[300px] rounded-2xl border border-hairline bg-panel p-2 shadow-(--shell-shadow)',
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
