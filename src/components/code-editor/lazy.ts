/** Loads CodeMirror and the viewer; the module is cached, so calling it again is free. */
export const loadCodeViewer = () => import('./CodeViewer.vue')

/** What `codeViewerTheme` draws, in pixels: its lines, its padding, its border and its cap. */
const viewer = { line: 10.5 * 1.55, padding: 2 * 6, border: 2 * 1, max: 16 * 16 }

/**
 * The height the viewer takes for `code` before line wrapping, so a collapsible measuring its
 * content while CodeMirror loads or lays out its lines opens to the right height.
 */
export function codeViewerHeight(code: string): number {
  const text = code.split('\n').length * viewer.line + viewer.padding
  return Math.min(text, viewer.max) + viewer.border
}
