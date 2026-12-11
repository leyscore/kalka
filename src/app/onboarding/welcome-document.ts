import { shallowRef } from 'vue'

import type { Fill } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'
import type { AgentHandle } from '@/app/presence/registry'

import type { WelcomeBoard } from './board/html'
import type { WelcomeLayers } from './board/layers'

/**
 * The welcome as a design tab: a real document whose frames are the welcome's steps. Each frame
 * draws itself when the person arrives on it, as Kalka's own agent builds it, and the answers
 * draw on its layers as they are given.
 */
export interface WelcomeDocument {
  tabId: string
  store: EditorStore
  layers: WelcomeLayers
  /** Kalka's own agent, whose cursor draws the frames. */
  agent: AgentHandle
  /** The frames already drawn, which stay as they are when the person comes back. */
  drawn: Set<WelcomeBoard>
}

/** The welcome's tab while the welcome is open. */
export const welcomeDocument = shallowRef<WelcomeDocument | null>(null)

/** A colour as the scene graph keeps it, from a `#RRGGBB` string or `transparent`. */
export function solidFill(hex: string): Fill {
  const transparent = hex === 'transparent'
  const value = transparent ? 0 : Number.parseInt(hex.slice(1), 16)
  return {
    type: 'SOLID',
    color: {
      r: ((value >> 16) & 255) / 255,
      g: ((value >> 8) & 255) / 255,
      b: (value & 255) / 255,
      a: 1
    },
    opacity: transparent ? 0 : 1,
    visible: true,
    blendMode: 'NORMAL'
  }
}
