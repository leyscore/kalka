import { createAndBindNumberVariable } from '#vue/controls/binding-provider/number'
import { useVariableBinding } from '#vue/controls/variable-binding/use'

type Side = 'Top' | 'Right' | 'Bottom' | 'Left'
type SizeField = 'width' | 'height' | `${'min' | 'max'}${'Width' | 'Height'}`
type RadiusField = 'cornerRadius' | `${'top' | 'bottom'}${'Left' | 'Right'}Radius`
type SpacingField = 'itemSpacing' | 'counterAxisSpacing' | `padding${Side}`
type TextField =
  | `font${'Size' | 'Weight'}`
  | 'lineHeight'
  | 'letterSpacing'
  | `paragraph${'Spacing' | 'Indent'}`
type EffectField = `effects/${number}/${'radius' | 'spread' | 'offsetX' | 'offsetY'}`

/** The number of a layer that a variable can set. */
export type NumberBindingPath =
  | SizeField
  | RadiusField
  | SpacingField
  | TextField
  | EffectField
  | 'opacity'

/** Binds one number of a layer to the document's number variables. */
export function useNumberVariableBinding(path: NumberBindingPath) {
  const binding = useVariableBinding({ type: 'FLOAT', path })
  return {
    ...binding,
    numberVariables: binding.variables,
    createAndBindVariable: (nodeId: string, value: number, name?: string) =>
      createAndBindNumberVariable(binding.store, { nodeId, path }, value, name)
  }
}
