/** What making a document ready can report, by what each word tells. Diagnostics checks with it. */
export const PREPARATION_WORDS = {
  /** What it is for: a document to open, or one already open to show another way. */
  kind: [
    'document-open',
    'storage-open',
    'demo-load',
    'recovery-restore',
    'claude-design-import',
    'dom-import',
    'document-reload',
    'page-switch',
    'font-retry'
  ],
  /** The step it is at. It may leave some out. */
  phase: [
    'reading',
    'decoding',
    'materializing',
    'populating-page',
    'resolving-fonts',
    'resolving-fallbacks',
    'layout',
    'preparing-render'
  ],
  /** Why it stopped: another took over, its tab closed, or the person had it stop. */
  cancelled: ['superseded', 'tab-closed', 'user'],
  /** The part of the work that failed. */
  failed: ['read-failed', 'decode-failed', 'font-failed', 'layout-failed', 'render-failed']
} as const

type Word<Topic extends keyof typeof PREPARATION_WORDS> = (typeof PREPARATION_WORDS)[Topic][number]

export type EditorPreparationKind = Word<'kind'>
export type EditorPreparationPhase = Word<'phase'>
export type EditorPreparationCancelReason = Word<'cancelled'>
export type EditorPreparationFailureCode = Word<'failed'>

export interface EditorPreparationProgress {
  completed: number
  total: number
  unit: 'bytes' | 'nodes' | 'fonts' | 'pages'
}

/** What a tab and its canvas say of the preparation under way. */
export type EditorPreparation = Readonly<{
  kind: EditorPreparationKind
  /** What is made ready, such as the name of a file or a page. */
  subject: string | null
  phase: EditorPreparationPhase
  /** What the phase is at, such as a font. */
  detail: string | null
  /** How far the phase is, when it can tell. */
  progress: EditorPreparationProgress | null
}>
