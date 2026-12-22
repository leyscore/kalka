import { Compartment, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { onBeforeUnmount, onMounted, shallowRef, watch, type ShallowRef } from 'vue'

import { resolvedAppTheme } from '@/app/shell/theme'

/** Whether the app is dark, for an extension that depends on it. */
export const isDark = () => resolvedAppTheme.value === 'dark'

/** What assistive technology calls the editor. */
export const named = (label: string) => EditorView.contentAttributes.of({ 'aria-label': label })

/**
 * A CodeMirror view in `host`, from mount to unmount. It opens on `text`, and its owner dispatches
 * what comes after. Each `live` extension is built again when the reactive state it read changes,
 * and swapped in place, which leaves the document, the folds and the scroll as they are.
 */
export function useCodeMirror(
  host: Readonly<ShallowRef<HTMLElement | null>>,
  options: { text: () => string; extensions: Extension; live: ReadonlyArray<() => Extension> }
) {
  const view = shallowRef<EditorView>()
  const slots = options.live.map((build) => ({ build, slot: new Compartment() }))
  for (const { build, slot } of slots)
    watch(build, (extension) => view.value?.dispatch({ effects: slot.reconfigure(extension) }))

  onMounted(() => {
    if (!host.value) return
    const live = slots.map(({ build, slot }) => slot.of(build()))
    view.value = new EditorView({
      parent: host.value,
      doc: options.text(),
      extensions: [options.extensions, live]
    })
  })
  onBeforeUnmount(() => view.value?.destroy())

  return view
}
