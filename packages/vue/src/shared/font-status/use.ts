import { isEqual, uniq } from 'es-toolkit'
import { computed } from 'vue'

import { DEFAULT_FONT_FAMILY } from '@kalka/core/constants'
import { fontManager } from '@kalka/core/text'
import type { SceneNode } from '@kalka/scene-graph'

/** The families a text is set in, each once. */
function familiesOf({ fontFamily, styleRuns }: SceneNode): string[] {
  const inRuns = styleRuns.flatMap(({ style }) => style.fontFamily || [])
  return uniq([fontFamily || DEFAULT_FONT_FAMILY, ...inRuns])
}

/** The fonts a text layer asks for that are not loaded, for a panel to warn about. */
export function useNodeFontStatus(node: () => SceneNode | null | undefined) {
  // Typing replaces the layer's style runs on every keystroke; the list keeps its identity while
  // its fonts stay the same, so a warning that shows it does not re-render the whole panel.
  const missingFonts = computed<string[]>((previous) => {
    const layer = node()
    const families = layer?.type === 'TEXT' ? familiesOf(layer) : []
    const missing = families.filter((family) => !fontManager.isLoaded(family))
    return previous && isEqual(previous, missing) ? previous : missing
  })
  return { missingFonts, hasMissingFonts: computed(() => missingFonts.value.length > 0) }
}
