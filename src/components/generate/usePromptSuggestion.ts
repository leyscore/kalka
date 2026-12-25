import { onScopeDispose, readonly, ref } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'
import { generateDialog } from '@/app/editor/generate/dialog'
import type { Spot } from '@/app/editor/generate/spot'
import { canSuggestPrompt, suggestPrompt } from '@/app/editor/generate/suggest'

/** A coding agent takes up to half a minute to start before it reads the question. */
const PATIENCE_MS = 120_000

/**
 * Writes the prompt of an image for `spot`: by itself when the field holds nothing of the
 * person's, and again when asked. What the person types meanwhile stays.
 */
export function usePromptSuggestion(store: EditorStore, spot: Spot | null) {
  const { prompts, suggested } = generateDialog
  const available = spot !== null && canSuggestPrompt()
  const writing = ref(false)
  const failure = ref('')
  const closed = new AbortController()
  onScopeDispose(() => closed.abort())

  async function write(tellsFailure: boolean): Promise<void> {
    if (!spot || writing.value) return
    const before = prompts.value.image
    writing.value = true
    failure.value = ''
    try {
      const signal = AbortSignal.any([closed.signal, AbortSignal.timeout(PATIENCE_MS)])
      const prompt = await suggestPrompt(store, spot, signal)
      if (closed.signal.aborted || prompts.value.image !== before) return
      prompts.value.image = prompt
      suggested.value = { prompt, spot: spot.id }
    } catch (error) {
      if (tellsFailure) failure.value = error instanceof Error ? error.message : String(error)
    } finally {
      writing.value = false
    }
  }

  const written = prompts.value.image.trim()
  const isForAnotherSpot =
    written === suggested.value?.prompt.trim() && suggested.value.spot !== spot?.id
  if (available && isForAnotherSpot) prompts.value.image = ''
  if (available && (!written || isForAnotherSpot)) void write(false)

  return { available, writing: readonly(writing), failure, suggest: () => write(true) }
}
