import { computed, onBeforeUnmount, ref, watch } from 'vue'

import { useEditorEvent, useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { appPreferences, updateDefaultCodeSource } from '@/app/settings/preferences/store'

import { generatedCodeFor, selectionHTMLCode } from '../generated'
import { useCodeLayers } from '../layers/use'
import type { CodeSource } from '../source'
import { useCodePreview } from './preview'

interface CodePanelOptions {
  /** Whether the panel shows; a hidden one follows nothing. */
  active: () => boolean
  /** Writes canvas changes into code the person has edited, keeping the rest as written. */
  patchCode: () => void
}

/**
 * The Code tab: the selection as code, in step with the canvas both ways. Code nobody has written
 * in is generated again when the canvas changes; code the person wrote is patched where layers
 * changed, and drawn as it is typed. Another selection starts over with its own code.
 */
export function useCodePanel({ active, patchCode }: CodePanelOptions) {
  const store = useEditorStore()
  const { code: messages } = useI18n()

  const source = ref<CodeSource>(appPreferences.value.code.defaultSource)
  const draft = ref('')
  /** Turns true with the first typed character, and false when code is generated again. */
  const edited = ref(false)
  const layers = useCodeLayers(() => source.value)
  const selection = computed(() => [...store.state.selectedIds].join(','))

  /** Ids of the layers whose code is shown, to notice when the selection changes. */
  let followed: string | null = null
  /** The scene as a preview left it, which the code already describes. */
  let previewed: number | null = null

  const preview = useCodePreview({
    code: () => draft.value,
    onDrawn: (drawn) => {
      layers.links.value = { kind: 'lines', layers: drawn }
    },
    onEnd: () => {
      followed = selection.value
      previewed = store.state.sceneVersion
    }
  })

  /** What the HTML on show was exported from; an export may lay layers out, so it is noted after. */
  let exported: { selection: string; scene: number } | null = null
  let latestExport = 0

  async function showHTML() {
    const shown = selection.value
    if (exported?.selection === shown && exported.scene === store.state.sceneVersion) return
    const version = ++latestExport
    const ids = [...store.state.selectedIds]
    let html = `<!-- ${messages.value.noSelection}. ${messages.value.noSelectionHTMLCSS} -->`
    if (ids.length > 0) {
      const generated = await selectionHTMLCode(store.graph, ids)
      if (version !== latestExport || source.value !== 'html-css') return
      html = generated.code
      followed = selection.value
    }
    exported = { selection: shown, scene: store.state.sceneVersion }
    draft.value = html
  }

  /** Shows the code of the selection, replacing whatever the editor held. */
  function show() {
    if (source.value === 'html-css') {
      layers.links.value = null
      void showHTML()
      return
    }
    const { code, layerIds } = generatedCodeFor(source.value, store.graph, [
      ...store.state.selectedIds
    ])
    followed = selection.value
    layers.links.value = { kind: 'order', layerIds }
    draft.value = code
  }

  /** `live`: a drag shows a value that is not in the document yet. */
  function followCanvas(live = false) {
    if (!active() || preview.isDrawing()) return
    if (selection.value !== followed && source.value !== 'html-css') {
      preview.leave()
      edited.value = false
    }
    if (!edited.value) show()
    // A drag leaves the scene's version alone, so it is followed whatever the version.
    else if (live || store.state.sceneVersion !== previewed) patchCode()
  }
  watch([() => store.state.sceneVersion, selection, source, active], () => followCanvas(), {
    immediate: true
  })

  /** Scrubbing sends many updates per frame, and generating code is slower than that. */
  let frame = 0
  useEditorEvent('node:previewUpdated', () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0
      followCanvas(true)
    })
  })

  watch(active, (shows) => {
    if (!shows) void preview.finish()
  })
  onBeforeUnmount(() => {
    cancelAnimationFrame(frame)
    void preview.finish()
  })

  /** "Write JSX" with nothing selected keeps the editor open until something is. */
  const composing = ref(false)
  watch(
    () => store.state.selectedIds.size,
    (size) => {
      if (size > 0) composing.value = false
    }
  )

  return {
    source,
    draft,
    edited,
    composing,
    layers,
    status: preview.status,
    error: preview.error,

    /** Only Design JSX writes back into the document. */
    readOnly: computed(() => source.value !== 'design-jsx'),
    /**
     * Without a selection there is no code to show, and a template would look like a real
     * layer's. HTML and CSS say so in their read-only editor instead.
     */
    empty: computed(
      () =>
        store.state.selectedIds.size === 0 &&
        source.value !== 'html-css' &&
        !composing.value &&
        !preview.editing.value &&
        !edited.value
    ),

    /** The editor's text changed. Patches from the canvas match it; only typing draws. */
    write(text: string, origin: 'user' | 'layers') {
      draft.value = text
      if (origin === 'layers') return
      edited.value = true
      preview.typed()
    },

    async changeSource(next: CodeSource) {
      if (next === source.value) return
      await preview.finish()
      preview.clear()
      edited.value = false
      exported = null
      // The watcher shows the code in its new language.
      source.value = next
      updateDefaultCodeSource(next)
    },

    async reset() {
      await preview.reset()
      preview.clear()
      edited.value = false
      show()
    }
  }
}
