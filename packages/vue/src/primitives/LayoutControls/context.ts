import type { ShallowUnwrapRef } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'

import type { useLayout } from '#vue/controls/layout/use'
import { createContext } from '#vue/internal/create-context'

/** The layout controls as the fields below the root read them, once a layer is selected. */
export type LayoutControlsContext = Omit<ShallowUnwrapRef<ReturnType<typeof useLayout>>, 'node'> & {
  node: SceneNode
}

export const [useLayoutControlsContext, provideLayoutControls] =
  createContext<LayoutControlsContext>('LayoutControls')
