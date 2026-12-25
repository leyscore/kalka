import { computed, onScopeDispose, readonly, ref, watch, type Ref } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'
import { generateDialog } from '@/app/editor/generate/dialog'
import type { ImageShape } from '@/app/editor/generate/shapes'
import type { Spot } from '@/app/editor/generate/spot'
import type { StyleChoice } from '@/app/editor/generate/styles'
import { canSuggestPrompt, suggestPrompt } from '@/app/editor/generate/suggest'

/** A coding agent takes up to half a minute to start before it reads the question. */
const PATIENCE_MS = 120_000

interface Wanted {
  spot: Spot | null
  style: Readonly<Ref<StyleChoice>>
  shape: Readonly<Ref<ImageShape>>
}

/**
 * Writes the prompt of an image in the chosen style: for `spot`, by itself when the field holds
 * nothing of the person's, or from the idea they typed, when asked. A prompt Kalka wrote follows
 * the style. What the person types meanwhile stays.
 */
export function usePromptSuggestion(store: EditorStore, { spot, style, shape }: Wanted) {
  const { prompts, suggested } = generateDialog
  const available = canSuggestPrompt()
  const failure = ref('')
  const running = ref<AbortController | null>(null)
  onScopeDispose(() => running.value?.abort())

  /** The prompt in the field, when it is Kalka's and nobody changed it. */
  const written = computed(() =>
    suggested.value?.prompt === prompts.value.image.trim() ? suggested.value : null
  )
  /** The person's words to develop. */
  const idea = computed(() => (written.value ? written.value.idea : prompts.value.image.trim()))

  async function write(tellsFailure: boolean): Promise<void> {
    if (!available || (!spot && !idea.value)) return
    running.value?.abort()
    const run = new AbortController()
    running.value = run
    failure.value = ''
    const before = prompts.value.image
    const request = { spot, idea: idea.value, style: style.value, shape: shape.value }
    try {
      const signal = AbortSignal.any([run.signal, AbortSignal.timeout(PATIENCE_MS)])
      const prompt = await suggestPrompt(store, request, signal)
      if (run.signal.aborted || prompts.value.image !== before) return
      prompts.value.image = prompt
      suggested.value = { prompt, spot: spot?.id ?? null, style: request.style, idea: request.idea }
    } catch (error) {
      if (tellsFailure && !run.signal.aborted) {
        failure.value = error instanceof Error ? error.message : String(error)
      }
    } finally {
      if (running.value === run) running.value = null
    }
  }

  function restoreIdea() {
    prompts.value.image = idea.value
  }

  const isForAnotherSpot = written.value?.idea === '' && written.value.spot !== spot?.id
  if (available && spot && isForAnotherSpot) prompts.value.image = ''
  if (spot && !prompts.value.image.trim()) void write(false)
  watch(style, () => {
    if (written.value || running.value) void write(true)
  })

  return {
    available,
    writing: computed(() => running.value !== null),
    failure: readonly(failure),
    idea,
    written,
    suggest: () => write(true),
    restoreIdea
  }
}
