import { omit } from 'es-toolkit/object'
import { readonly, shallowRef, type Ref } from 'vue'

import type {
  DocumentPreviewOptions,
  DocumentWorkspaceItem,
  DocumentWorkspaceSource
} from '#vue/document/workspace/types'
import { createVisibleDirective } from '#vue/document/workspace/visible'

const DEFAULT_CONCURRENCY = 6

/** At least one at a time, whatever number was asked for. */
function wholeConcurrency(asked = DEFAULT_CONCURRENCY): number {
  return Number.isFinite(asked) ? Math.max(1, Math.floor(asked)) : DEFAULT_CONCURRENCY
}

function changeDates(items: readonly DocumentWorkspaceItem[]): ReadonlyMap<string, string> {
  return new Map(items.map(({ id, updatedAt }) => [id, updatedAt]))
}

/** The pictures of documents, loaded a few at a time as they come into view. */
export function createDocumentPreviews<Item extends DocumentWorkspaceItem>(
  source: DocumentWorkspaceSource<Item>,
  documents: Readonly<Ref<readonly Item[]>>,
  { previewConcurrency, previewMimeType = 'image/png', onPreviewError }: DocumentPreviewOptions
) {
  const urls = shallowRef<Record<string, string>>({})
  const errors = shallowRef<Record<string, unknown>>({})
  /** The ids whose turn has not come yet, the first asked for first. */
  const waiting = new Set<string>()
  /** The loads under way; an outdated one gives a picture that nobody wants any more. */
  const loading = new Map<string, { outdated: boolean }>()
  const concurrency = wholeConcurrency(previewConcurrency)
  let disposed = false

  function forgetError(id: string): void {
    if (id in errors.value) errors.value = omit(errors.value, [id])
  }

  function reportError(id: string, error: unknown): void {
    errors.value = { ...errors.value, [id]: error }
    try {
      onPreviewError?.(id, error)
    } catch (thrown) {
      console.error('[Vue] Preview error callback failed:', thrown)
    }
  }

  /** Takes a document's picture away, and the one on its way to it. */
  function discard(id: string): void {
    const load = loading.get(id)
    if (load) load.outdated = true
    if (!(id in urls.value)) return
    URL.revokeObjectURL(urls.value[id])
    urls.value = omit(urls.value, [id])
  }

  async function load(id: string): Promise<void> {
    const current = { outdated: false }
    loading.set(id, current)
    try {
      const bytes = await source.loadPreview(id)
      if (bytes?.byteLength && !current.outdated) {
        const picture = new Blob([Uint8Array.from(bytes)], { type: previewMimeType })
        urls.value = { ...urls.value, [id]: URL.createObjectURL(picture) }
      }
    } catch (error) {
      if (!current.outdated) reportError(id, error)
    }
    loading.delete(id)
    // The document changed meanwhile: its new picture waits for its turn like any other.
    if (current.outdated && documents.value.some((item) => item.id === id)) loadPreview(id)
    loadNext()
  }

  function loadNext(): void {
    for (const id of waiting) {
      if (loading.size >= concurrency) return
      waiting.delete(id)
      void load(id)
    }
  }

  /** Loads a document's picture, unless it is there or on its way. */
  function loadPreview(id: string): void {
    if (disposed || id in urls.value || loading.has(id) || waiting.has(id)) return
    forgetError(id)
    waiting.add(id)
    loadNext()
  }

  /** Drops the pictures that a new list of documents outdates, and loads those still needed. */
  function reconcile(items: readonly Item[]): void {
    const before = changeDates(documents.value)
    const after = changeDates(items)
    const known = new Set([
      ...Object.keys(urls.value),
      ...loading.keys(),
      ...waiting,
      ...Object.keys(errors.value)
    ])
    for (const id of known) {
      if (before.get(id) === after.get(id)) continue
      discard(id)
      forgetError(id)
      if (!after.has(id)) waiting.delete(id)
      else if (!loading.has(id)) waiting.add(id)
    }
    loadNext()
  }

  function clearPreviews(): void {
    waiting.clear()
    for (const id of new Set([...Object.keys(urls.value), ...loading.keys()])) discard(id)
    errors.value = {}
  }

  return {
    previewUrls: readonly(urls),
    previewErrors: readonly(errors),
    previewURL: (id: string): string | null => urls.value[id] ?? null,
    loadPreview,
    previewDirective: createVisibleDirective(loadPreview),
    reconcile,
    clearPreviews,
    dispose: () => {
      disposed = true
      clearPreviews()
    }
  }
}
