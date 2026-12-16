import { tv } from 'tailwind-variants'

/**
 * The welcome, full screen: the illustration on the left, the question on the right with its
 * progress, its choices and one action. On a narrow window the illustration steps aside.
 */
export const welcomeScreen = tv({
  slots: {
    root: 'fixed inset-0 z-[45] grid grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] bg-canvas p-3 text-surface outline-none animate-in fade-in duration-300 max-md:grid-cols-1 motion-reduce:animate-none',
    column:
      'flex min-h-0 flex-col gap-7 overflow-y-auto px-[clamp(24px,5vw,72px)] pt-10 pb-6 animate-in fade-in slide-in-from-bottom-1 duration-300 motion-reduce:animate-none [&_h2]:outline-none',
    top: 'flex items-center gap-4',
    progress: 'flex w-40 items-center gap-1.5',
    progressStep:
      'h-[3px] flex-1 rounded-full bg-surface/15 transition-colors duration-300 data-[done=true]:bg-accent motion-reduce:transition-none',
    progressText: 'text-xs text-muted tabular-nums',
    sound:
      'ml-auto grid size-8 cursor-pointer place-items-center rounded-full text-muted transition-colors outline-none hover:bg-surface/[0.06] hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50',
    skip: 'h-8 cursor-pointer rounded-full px-3 text-xs text-muted transition-colors outline-none hover:text-surface focus-visible:ring-2 focus-visible:ring-accent/50',
    heading: 'flex flex-col gap-3',
    title:
      'font-display text-[clamp(30px,3.3vw,42px)] leading-[1.05] font-bold tracking-[-0.025em] text-balance text-surface',
    intro: 'max-w-[460px] text-[15px] leading-relaxed text-pretty text-muted',
    field: 'flex flex-col gap-2',
    label: 'text-[13px] font-medium text-surface',
    input:
      'h-12 w-full max-w-[460px] rounded-xl bg-surface/[0.04] px-4 text-base text-surface shadow-[inset_0_0_0_1.5px_var(--color-hairline)] transition-shadow outline-none placeholder:text-muted focus:shadow-[inset_0_0_0_1.5px_var(--color-accent)]',
    hint: 'max-w-[460px] text-xs leading-relaxed text-muted',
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
    summary: 'flex max-w-[560px] flex-col',
    summaryRow:
      'flex items-center justify-between gap-4 border-t border-hairline py-3.5 text-sm text-surface',
    summaryLabel: 'text-[13px] text-muted',
    summaryValue: 'flex items-center gap-2',
    progressBar: 'h-1 w-14 overflow-hidden rounded-full bg-surface/15',
    progressFill: 'block h-full rounded-full bg-accent transition-[width] duration-500',
    nav: 'mt-auto flex items-center gap-2 pt-4',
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
    root: 'relative isolate min-h-0 overflow-hidden rounded-2xl max-md:hidden',
    brand:
      'absolute top-5 left-6 z-10 flex items-center gap-2 text-[15px] font-semibold text-white',
    brandMark: 'h-5 w-auto',
    stage:
      'absolute top-1/2 left-1/2 aspect-[6/5] w-[min(90%,640px)] -translate-x-1/2 -translate-y-1/2',
    board: 'absolute top-[4%] left-[6%] flex w-[62%] flex-col gap-1.5',
    boardName: 'text-[11px] text-white/70',
    page: 'flex aspect-[4/3.3] flex-col gap-3 overflow-hidden rounded-[10px] bg-[#fbfaf7] px-[6%] py-[5%] shadow-[0_24px_60px_rgb(2_8_42/0.35)] [&_i]:block',
    pageNav: 'flex items-center justify-between',
    pageLogo: 'h-2.5 w-14 rounded-sm bg-[#1a1a1a]',
    pageLinks: 'flex gap-2.5 [&_i]:h-1.5 [&_i]:w-7 [&_i]:rounded-full [&_i]:bg-[#d4d4d0]',
    pageTitle:
      'h-4 rounded bg-[#1a1a1a] data-[line="1"]:w-[88%] data-[line="2"]:w-[60%] [[data-view=draw]_&]:data-[line="2"]:w-[38%]',
    pageText: 'h-1.5 w-[70%] rounded-full bg-[#c9c9c4]',
    pageButtons:
      'flex gap-2 [&_i]:h-6 [&_i]:rounded-full [&_i:first-child]:w-[72px] [&_i:first-child]:bg-accent [&_i:last-child]:w-[58px] [&_i:last-child]:shadow-[inset_0_0_0_1px_#cfcfca]',
    pageHero: 'min-h-0 flex-1 rounded-lg bg-linear-to-br from-[#dfe6ff] to-[#f3e9dc]',
    cursor: 'absolute flex flex-col items-start gap-0.5 drop-shadow-[0_6px_14px_rgb(0_0_0/0.25)]',
    arrow:
      'ml-0.5 mt-0.5 size-[15px] [filter:drop-shadow(0_0_0.8px_#fff)_drop-shadow(0_0_0.8px_#fff)_drop-shadow(0_0_0.6px_#fff)]',
    arrowFill: 'block size-full bg-(--cursor) [clip-path:polygon(0_0,97%_48%,54%_59%,34%_100%)]',
    tag: 'ml-3 flex items-center gap-1 rounded-[7px] bg-(--cursor) px-[7px] py-1 text-[11px] leading-none font-medium whitespace-nowrap text-white',
    agentCursor: 'top-[22%] left-[50%]',
    personCursor: 'top-[54%] left-[18%]',
    code: 'absolute top-[66%] left-[44%] rounded-xl bg-[#0d1846]/90 px-3.5 py-2.5 font-mono text-xs leading-relaxed text-[#c9d1f0] shadow-[0_0_0_1px_rgb(255_255_255/0.12),0_20px_50px_rgb(2_8_42/0.45)]',
    codeTag: 'text-[#8fa6ff]',
    codeAttr: 'text-[#f2b632]',
    codeValue: 'text-[#9be3b0]',
    comment:
      'absolute top-[40%] left-[46%] flex w-[46%] flex-col gap-2 rounded-xl border border-border bg-panel p-3 shadow-[0_20px_50px_rgb(2_8_42/0.5)] animate-in fade-in zoom-in-95 duration-300 motion-reduce:animate-none',
    commentHead: 'flex items-center gap-2',
    commentAvatar: 'grid size-[22px] place-items-center rounded-full bg-[#0d1846]',
    commentName: 'text-[12.5px] font-semibold text-surface',
    commentTime: 'text-[11px] text-muted',
    commentText: 'text-[12.5px] leading-snug text-surface/85',
    commentJob: 'w-fit rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-link',
    chat: 'absolute top-[30%] right-0 flex w-[56%] flex-col overflow-hidden rounded-xl border border-border bg-panel shadow-[0_24px_60px_rgb(2_8_42/0.55)] animate-in fade-in slide-in-from-bottom-2 duration-300 motion-reduce:animate-none',
    messages: 'flex flex-col gap-2.5 px-3 py-3',
    userMessage:
      'max-w-[85%] self-end rounded-xl bg-surface/[0.08] px-3 py-2 text-[12.5px] text-surface',
    agentMessage: 'flex items-start gap-2 text-[12.5px] leading-snug text-surface/85',
    run: 'h-1 overflow-hidden rounded-full bg-surface/10',
    runBar: 'block h-full w-1/2 rounded-full bg-linear-to-r from-accent to-link'
  }
})

/** The welcome's opening film, over everything, on the night its first frame opens with. */
export const welcomeIntro = tv({
  slots: {
    cover: 'fixed inset-0 z-[60] bg-[#040A2E]',
    root: 'fixed inset-0 z-[60] isolate cursor-default overflow-hidden bg-[#040A2E] will-change-transform',
    film: 'absolute inset-0 size-full object-cover'
  }
})
