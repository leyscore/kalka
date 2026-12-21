import { capitalize, defineComponent, h, type SetupContext } from 'vue'

import { useNumberField } from '#vue/primitives/NumberField/context'

export type NumberFieldPartName = 'leading' | 'unit' | 'trailing' | 'menu'

/** A `<span>` beside the value that carries the field's state, for its theme to style. */
const numberFieldPart = (part: NumberFieldPartName) =>
  defineComponent({
    name: `NumberField${capitalize(part)}`,
    inheritAttrs: false,
    setup(_, { attrs, slots }: SetupContext) {
      const { stateAttrs, slotProps } = useNumberField()
      return () => {
        const own = { ...attrs, ...stateAttrs.value, 'data-slot': part }
        return h('span', own, slots.default?.(slotProps.value))
      }
    }
  })

export const NumberFieldLeading = numberFieldPart('leading')
export const NumberFieldUnit = numberFieldPart('unit')
export const NumberFieldTrailing = numberFieldPart('trailing')
export const NumberFieldMenu = numberFieldPart('menu')
