import { ref } from 'vue'

import type { GeneratedKind } from './kinds'
import type { Spot } from './spot'
import type { StyleChoice } from './styles'

/** A prompt Kalka wrote, and what it was written from. */
export interface WrittenPrompt {
  prompt: string
  spot: Spot['id'] | null
  style: StyleChoice
  /** The person's own words it develops, which they can have back; empty when there were none. */
  idea: string
}

/** The Generate dialog, opened from the toolbar, the Object menu or the palette. */
export const generateDialog = {
  open: ref(false),
  kind: ref<GeneratedKind>('svg'),
  /** What is asked, kept while the dialog is closed so that it can be tried again. */
  prompts: ref<Record<GeneratedKind, string>>({ svg: '', image: '' }),
  /** The last prompt Kalka wrote; another spot gets its own. */
  suggested: ref<WrittenPrompt | null>(null)
}

export function openGenerate(kind: GeneratedKind): void {
  generateDialog.kind.value = kind
  generateDialog.open.value = true
}
