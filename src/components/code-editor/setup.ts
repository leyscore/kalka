import { closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { bracketMatching, foldGutter, foldKeymap, indentOnInput } from '@codemirror/language'
import { lintKeymap } from '@codemirror/lint'
import { searchKeymap } from '@codemirror/search'
import { EditorState, type Extension } from '@codemirror/state'
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers
} from '@codemirror/view'

import type { CodeSource } from '@/app/code/source'

import { designJSX } from './design-jsx'

/** What the Code tab's editor offers in every language. */
export const editing: Extension = [
  lineNumbers(),
  foldGutter(),
  highlightSpecialChars(),
  highlightActiveLine(),
  highlightActiveLineGutter(),
  drawSelection(),
  EditorState.allowMultipleSelections.of(true),
  EditorView.lineWrapping,
  history(),
  indentOnInput(),
  bracketMatching(),
  closeBrackets(),
  keymap.of(
    [
      // Undo stays in the code on every platform: the canvas has its own on the same keys.
      { key: 'Ctrl-z', run: undo },
      { key: 'Ctrl-Shift-z', run: redo },
      closeBracketsKeymap,
      defaultKeymap,
      searchKeymap,
      historyKeymap,
      foldKeymap,
      completionKeymap,
      lintKeymap
    ].flat()
  )
]

export function languageOf(source: CodeSource): Extension {
  if (source === 'html-css') return html()
  const jsx = javascript({ jsx: true, typescript: true })
  return source === 'design-jsx' ? [jsx, designJSX()] : jsx
}

/** Read-only code still takes a cursor, which picks the layer to mark on the canvas. */
export function editable(readOnly: boolean): Extension {
  return [
    EditorState.readOnly.of(readOnly),
    EditorView.contentAttributes.of({ 'aria-readonly': `${readOnly}` })
  ]
}
