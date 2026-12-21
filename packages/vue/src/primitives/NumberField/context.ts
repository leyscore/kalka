import { createContext } from '#vue/internal/create-context'
import type { NumberFieldContext } from '#vue/primitives/NumberField/types'

const context = createContext<NumberFieldContext>('NumberField')

export const [useNumberField, provideNumberField] = context
