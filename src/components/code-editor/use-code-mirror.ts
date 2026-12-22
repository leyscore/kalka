import { Compartment, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { onBeforeUnmount, onMounted, shallowRef, watch, type ShallowRef } from 'vue'

import { resolvedAppTheme } from '@/app/shell/theme'

interface CodeMirrorSetup {
  /** The document the editor opens with; later changes are the caller's to dispatch. */
  doc: () => string
  /** The editor's accessible name. */
  label: () => string
  /** The look for a light or dark app. */
  theme: (dark: boolean) => Extension
  /** Extensions that last as long as the editor. */
  extensions: Extension
  /** Extensions built again whenever the reactive state they read changes. */
  live?: Array<() => Extension>
}

/**
 * A CodeMirror view in `host` for the component's lifetime. What changes with the app or the
 * component (the label, the theme, each `live` extension) is swapped in place, so the document,
 * the folds and the scroll stay.
 */
export function useCodeMirror(
  host: Readonly<ShallowRef<HTMLElement | null>>,
  { doc, label, theme, extensions, live = [] }: CodeMirrorSetup
): Readonly<ShallowRef<EditorView | undefined>> {
  const view = shallowRef<EditorView>()
  const swappable = [
    () => EditorView.contentAttributes.of({ 'aria-label': label() }),
    () => theme(resolvedAppTheme.value === 'dark'),
    ...live
  ].map((build) => {
    const slot = new Compartment()
    watch(build, (extension) => view.value?.dispatch({ effects: slot.reconfigure(extension) }))
    return () => slot.of(build())
  })

  onMounted(() => {
    if (!host.value) return
    view.value = new EditorView({
      parent: host.value,
      doc: doc(),
      extensions: [extensions, swappable.map((extension) => extension())]
    })
  })
  onBeforeUnmount(() => view.value?.destroy())

  return view
}
