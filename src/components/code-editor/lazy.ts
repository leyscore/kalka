/** CodeMirror is large, so it is downloaded the first time code is shown. */
export const loadCodeViewer = () => import('./CodeViewer.vue')

/** What `codeViewerTheme` draws, in pixels: its lines, its padding, its border and its cap. */
const viewer = { line: 10.5 * 1.55, padding: 2 * 6, border: 2 * 1, max: 16 * 16 }

/**
 * Estimates the final height before CodeMirror is there, for the opening animation of a card.
 * Wrapped lines are not counted.
 */
export function codeViewerHeight(code: string): number {
  const text = code.split('\n').length * viewer.line + viewer.padding
  return Math.min(text, viewer.max) + viewer.border
}
