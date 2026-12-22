import { createTypographyActions } from '#vue/controls/typography/actions'
import { createTypographyState, TYPOGRAPHY_WEIGHTS } from '#vue/controls/typography/state'
import { useEditor } from '#vue/editor/context'

/** Fetches the font face a text layer is about to use. */
export interface TypographyFontLoader {
  load: (family: string, style: string) => Promise<unknown>
}

/** Options for {@link useTypography}. */
export interface UseTypographyOptions {
  /** Called before the family or weight changes, so the text never shows without its face. */
  fontLoader?: TypographyFontLoader
}

/**
 * Returns typography-related state and actions for the current text selection.
 *
 * This composable is designed for text property panels and formatting controls.
 */
export function useTypography(options: UseTypographyOptions = {}) {
  const editor = useEditor()
  const state = createTypographyState(editor)
  const actions = createTypographyActions({ editor, options, ...state })
  return { editor, weights: TYPOGRAPHY_WEIGHTS, ...state, ...actions }
}
