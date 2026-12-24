import { DEFAULT_SHAPE_FILL } from '@kalka/core/constants'

import { useColorVariableBinding } from '#vue/controls/color-variable-binding/use'

/**
 * What a fills list needs beside its rows: the color variables a fill can take, and the fill that
 * its add button gives.
 */
export function useFillControls() {
  const ctx = useColorVariableBinding('fills')

  return {
    ...ctx,
    defaultFill: DEFAULT_SHAPE_FILL
  }
}
