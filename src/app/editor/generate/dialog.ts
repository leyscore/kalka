import { ref } from 'vue'

import type { GeneratedKind } from './kinds'
import type { Spot } from './spot'

/** The Generate dialog, opened from the toolbar, the Object menu or the palette. */
export const generateDialog = {
  open: ref(false),
  kind: ref<GeneratedKind>('svg'),
  /** What is asked, kept while the dialog is closed so that it can be tried again. */
  prompts: ref<Record<GeneratedKind, string>>({ svg: '', image: '' }),
  /** The last prompt Kalka wrote and the spot it was for; another spot gets its own. */
  suggested: ref<{ prompt: string; spot: Spot['id'] } | null>(null)
}

export function openGenerate(kind: GeneratedKind): void {
  generateDialog.kind.value = kind
  generateDialog.open.value = true
}
