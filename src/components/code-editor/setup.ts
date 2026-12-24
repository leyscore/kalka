import { closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { bracketMatching, foldGutter, foldKeymap, indentOnInput } from '@codemirror/language'
import { lintKeymap } from '@codemirror/lint'
import { search, searchKeymap } from '@codemirror/search'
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

/** Code to read or to write shows and folds alike, and wraps in a narrow panel. */
const shown = [highlightSpecialChars(), foldGutter(), EditorView.lineWrapping]

/** What a viewer offers: moving through the code, folding it and searching it. */
export const reading: Extension = [
  shown,
  EditorState.readOnly.of(true),
  // It can be tabbed to without this; the attribute tells accessibility checkers so.
  EditorView.contentAttributes.of({ tabindex: '0' }),
  search({ top: true }),
  keymap.of(searchKeymap)
]

/** The canvas has undo on the same keys, so in code they work on every platform. */
const undoKeys = [
  { key: 'Ctrl-z', run: undo },
  { key: 'Ctrl-Shift-z', run: redo }
]

/** What the Code tab's editor offers in every language. */
export const editing: Extension = [
  lineNumbers(),
  shown,
  [highlightActiveLine(), highlightActiveLineGutter()],
  [drawSelection(), EditorState.allowMultipleSelections.of(true)],
  [bracketMatching(), closeBrackets(), indentOnInput()],
  history(),
  keymap.of([...undoKeys, ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap]),
  keymap.of([...historyKeymap, ...foldKeymap, ...completionKeymap, ...lintKeymap])
]

const jsx = () => javascript({ jsx: true, typescript: true })

/** The languages a viewer reads. */
export const VIEWER_LANGUAGES = { css, json, javascript: jsx, 'design-jsx': jsx }

export function languageOf(source: CodeSource): Extension {
  if (source === 'html-css') return html()
  return source === 'design-jsx' ? [jsx(), designJSX()] : jsx()
}

/** The content stays focusable when it is read-only, because the caret selects layers. */
export function editable(readOnly: boolean): Extension {
  return [
    EditorState.readOnly.of(readOnly),
    EditorView.contentAttributes.of({ 'aria-readonly': `${readOnly}` })
  ]
}
