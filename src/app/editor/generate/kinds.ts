import type { EditorStore } from '@/app/editor/active-store'
import { pointInMiddle } from '@/app/editor/canvas/middle'

import { imageModels } from './image-models'
import type { ModelChoice } from './models'
import { svgModels } from './svg-models'

/** What can be made from words. The ids name menu items and settings. */
export type GeneratedKind = 'svg' | 'image'

interface Kind {
  choice: ModelChoice
  /** What an answer without a drawing is said to lack. */
  noun: string
  /** Puts what was drawn in the middle of the view; false when it cannot be read. */
  place: (store: EditorStore, drawn: Uint8Array<ArrayBuffer>, name: string) => Promise<boolean>
}

const KINDS: Record<GeneratedKind, Kind> = {
  svg: {
    choice: svgModels,
    noun: 'SVG',
    place(store, drawn, name) {
      const { x, y } = pointInMiddle(store)
      const markup = new TextDecoder().decode(drawn)
      const look = { name, transparent: true }
      return store.pasteSVG(markup, x, y, { ...look, label: 'Generate SVG', inView: true })
    }
  },
  image: {
    choice: imageModels,
    noun: 'image',
    place(store, drawn, name) {
      const { x, y } = pointInMiddle(store)
      const file = new File([drawn], `${name}.png`, { type: 'image/png' })
      return store.placeFiles([file], x, y, { label: 'Generate image', inView: true })
    }
  }
}

export const kindOf = (kind: GeneratedKind): Kind => KINDS[kind]
