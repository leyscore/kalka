// What a preparation is for and how one ends are listed as values: diagnostics checks what it
// recorded against the same lists.

/** What a document is made ready for. */
export const EDITOR_PREPARATION_KINDS = [
  'document-open',
  'document-reload',
  'recovery-restore',
  'storage-open',
  'page-switch',
  'font-retry',
  'dom-import',
  'claude-design-import',
  'demo-load'
] as const
export type EditorPreparationKind = (typeof EDITOR_PREPARATION_KINDS)[number]

/** The steps a preparation goes through. It may leave some out. */
export const EDITOR_PREPARATION_PHASES = [
  'reading',
  'decoding',
  'materializing',
  'populating-page',
  'resolving-fonts',
  'resolving-fallbacks',
  'layout',
  'preparing-render'
] as const
export type EditorPreparationPhase = (typeof EDITOR_PREPARATION_PHASES)[number]

/** Why one stopped: another took over, its tab closed, or the person had it stop. */
export const EDITOR_PREPARATION_CANCEL_REASONS = ['superseded', 'tab-closed', 'user'] as const
export type EditorPreparationCancelReason = (typeof EDITOR_PREPARATION_CANCEL_REASONS)[number]

/** The part of the work that failed. */
export const EDITOR_PREPARATION_FAILURE_CODES = [
  'read-failed',
  'decode-failed',
  'font-failed',
  'layout-failed',
  'render-failed'
] as const
export type EditorPreparationFailureCode = (typeof EDITOR_PREPARATION_FAILURE_CODES)[number]

export interface EditorPreparationProgress {
  completed: number
  total: number
  unit: 'bytes' | 'nodes' | 'fonts' | 'pages'
}

/** What a tab and its canvas say of the preparation under way. */
export interface EditorPreparation {
  readonly kind: EditorPreparationKind
  /** The name of what is made ready, such as a file or a page. */
  readonly subject: string | null
  readonly phase: EditorPreparationPhase
  /** What the phase is at, such as a font. */
  readonly detail: string | null
  /** How far the phase is, when it can tell. */
  readonly progress: EditorPreparationProgress | null
}
