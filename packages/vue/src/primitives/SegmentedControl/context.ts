import { createContext } from '#vue/internal/create-context'
import type { SegmentedControlContext } from '#vue/primitives/SegmentedControl/types'

const context = createContext<SegmentedControlContext>('SegmentedControl')

export const [useSegmentedControl, provideSegmentedControl] = context
