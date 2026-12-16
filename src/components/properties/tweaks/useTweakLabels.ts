import { computed } from 'vue'

import type { TweakNames } from '@kalka/core/editor'
import type { TweakKind } from '@kalka/scene-graph'
import { useVariableMessages } from '@kalka/vue'

/** Each slider's name, and the names tweak variables take, in the person's language. */
export function useTweakLabels() {
  const messages = useVariableMessages()
  const kinds = computed<Record<TweakKind, string>>(() => ({
    spacing: messages.value.tweakSpacing,
    radius: messages.value.tweakRadius,
    headings: messages.value.tweakHeadings,
    text: messages.value.tweakText,
    contrast: messages.value.tweakContrast,
    shadow: messages.value.tweakShadow,
    accent: messages.value.tweakAccent,
    color: messages.value.tweakColor,
    dark: messages.value.tweakDark,
    font: messages.value.tweakFont
  }))
  const names = computed<TweakNames>(() => ({
    collection: (artboard) => messages.value.tweaksCollection({ artboard }),
    kinds: kinds.value
  }))
  return { messages, kinds, names }
}
