import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

/** Syntax colors that read on the panel's glass, over light and dark. */
const SYNTAX = {
  keyword: { light: '#7947a7', dark: '#c4a7e7' },
  tag: { light: '#145ca4', dark: '#82aaff' },
  text: { light: '#256638', dark: '#a3d9a5' },
  number: { light: '#8c4c11', dark: '#e5bc8b' },
  comment: { light: '#69727f', dark: '#969eaa' }
}

const token = (name: string) => `var(--color-${name})`
const tint = (name: string, percent: number) =>
  `color-mix(in srgb, ${token(name)} ${percent}%, transparent)`

const layout = {
  // The panel's glass shows through, as behind the properties panel's fields.
  '&': {
    height: '100%',
    fontSize: 'var(--text-xs)',
    color: token('surface'),
    backgroundColor: 'transparent'
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    overflow: 'auto',
    lineHeight: '1.65',
    fontFamily: 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)'
  },
  '.cm-content': { padding: '10px 0', caretColor: token('primary') },
  '.cm-line': { padding: '0 8px' },
  '.cm-gutters': { border: 'none', color: token('muted'), backgroundColor: 'transparent' },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '24px', padding: '0 4px 0 8px' },
  '.cm-foldGutter .cm-gutterElement': { padding: '0 2px' }
}

const marks = {
  '.cm-activeLine': { backgroundColor: tint('hover', 45) },
  '.cm-activeLineGutter': { color: token('surface'), backgroundColor: token('hover') },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: token('primary') },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
    backgroundColor: tint('accent', 22)
  },
  '&.cm-focused .cm-matchingBracket': {
    outline: `1px solid ${token('border')}`,
    backgroundColor: token('hover')
  },
  '.cm-searchMatch': {
    outline: `1px solid ${token('accent')}`,
    backgroundColor: tint('accent', 20)
  },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: tint('accent', 35) },
  // CodeMirror's default red makes the colored text on it hard to read.
  '.cm-deletedChunk .cm-deletedText': { backgroundColor: tint('error', 8) }
}

/** Completions, the search panel and their controls, as the app's own floating surfaces. */
const popups = {
  '.cm-tooltip, .cm-panels': {
    border: `1px solid ${token('float-border')}`,
    color: token('surface'),
    backgroundColor: token('float'),
    backdropFilter: 'blur(28px) saturate(150%)'
  },
  '.cm-tooltip': { overflow: 'hidden', borderRadius: '9px' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    color: token('surface'),
    backgroundColor: token('hover')
  },
  '.cm-textfield, .cm-button': {
    border: '1px solid transparent',
    borderRadius: '7px',
    font: 'inherit',
    color: token('surface'),
    background: token('input')
  }
}

function look(dark: boolean): Extension {
  const syntax = (kind: keyof typeof SYNTAX) => SYNTAX[kind][dark ? 'dark' : 'light']
  const colors = HighlightStyle.define([
    { tag: tags.keyword, color: syntax('keyword') },
    { tag: [tags.tagName, tags.typeName, tags.className], color: syntax('tag') },
    { tag: [tags.string, tags.attributeValue], color: syntax('text') },
    { tag: [tags.number, tags.bool, tags.null], color: syntax('number') },
    { tag: tags.comment, color: syntax('comment'), fontStyle: 'italic' },
    { tag: [tags.attributeName, tags.propertyName, tags.variableName], color: token('surface') },
    { tag: [tags.punctuation, tags.operator], color: token('muted') }
  ])
  return [
    EditorView.theme({ ...layout, ...marks, ...popups }, { dark }),
    syntaxHighlighting(colors)
  ]
}

const looks = { dark: look(true), light: look(false) }

/** The look of every code editor and viewer, in a light or dark app. */
export const codeEditorTheme = (dark: boolean) => looks[dark ? 'dark' : 'light']

/** Compact read-only code, as in chat tool calls, layered over `codeEditorTheme`. */
export const codeViewerTheme = EditorView.theme({
  '&, .cm-gutters': { backgroundColor: token('input') },
  '&': { fontSize: 'var(--text-2xs)', maxHeight: '16rem' },
  '.cm-content': { padding: '6px 0' },
  '.cm-scroller': { lineHeight: '1.55' },
  '.cm-line': { padding: '0 6px' }
})

/** Removes the height limit of `codeViewerTheme`, for a viewer that has a panel to itself. */
export const codeViewerFillTheme = EditorView.theme({ '&': { height: '100%', maxHeight: 'none' } })
