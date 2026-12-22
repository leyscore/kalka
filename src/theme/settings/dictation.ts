import { tv } from 'tailwind-variants'

/** Settings › Dictation: rows whose state is a green dot, a download, or a button. */
export const dictationSettings = tv({
  slots: {
    state: 'flex items-center gap-1.5 text-xs text-success',
    dot: 'size-1.5 rounded-full bg-success',
    controls: 'flex items-center gap-2',
    arriving: 'flex w-40 items-center gap-2',
    bar: 'flex-1',
    service: 'flex min-h-12 items-center gap-3 px-4 py-2.5',
    mark: 'grid size-8 shrink-0 place-items-center rounded-lg bg-panel-field text-surface',
    words: 'min-w-0 flex-1',
    name: 'block text-[13px] font-medium text-surface',
    hint: 'block text-xs text-muted',
    heard: 'px-4 py-3 text-[13px] leading-relaxed text-surface',
    heardTitle: 'mb-1 block text-xs text-muted',
    /** The microphone's level while it listens. */
    wave: 'flex h-4 items-center gap-0.5',
    waveBar: 'w-0.5 rounded-full bg-current'
  }
})
