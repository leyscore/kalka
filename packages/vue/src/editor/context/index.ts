import { inject, provide } from 'vue'
import type { InjectionKey } from 'vue'

import type { Editor } from '@kalka/core/editor'

/** Where the editor is provided, for apps and tests that provide it without a component. */
export const EDITOR_KEY: InjectionKey<Editor> = Symbol('kalka-editor')

/** Makes an editor the one that every component below reads. Call it in the shell's setup. */
export function provideEditor(editor: Editor): void {
  provide(EDITOR_KEY, editor)
}

/** The editor of the closest {@link provideEditor} above; throws where there is none. */
export function useEditor(): Editor {
  const editor = inject(EDITOR_KEY, undefined)
  if (editor) return editor
  throw new Error(
    '[kalka] useEditor() found no editor: call provideEditor(editor) in a component above this one.'
  )
}
