import { createContext } from '#vue/internal/create-context'
import type { LayerTreeContext } from '#vue/primitives/LayerTree/types'

const context = createContext<LayerTreeContext>('LayerTree')

export const [useLayerTree, provideLayerTree] = context
