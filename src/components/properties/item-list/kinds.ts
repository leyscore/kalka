import type { SharedStyleKind } from '@kalka/scene-graph'
import type { PropertyListKey, useI18n } from '@kalka/vue'

type PanelText = keyof ReturnType<typeof useI18n>['panels']['value']

interface ListKind {
  /** The shared styles that can stand in for the whole list. */
  style: SharedStyleKind
  title: PanelText
  add: PanelText
  remove: PanelText
  /** Said when the selected layers do not hold the same list. */
  mixed: PanelText
}

/** How the panel names each list a layer holds. */
export const LIST_KINDS = {
  fills: {
    style: 'fill',
    title: 'fill',
    add: 'addFill',
    remove: 'removeFill',
    mixed: 'mixedFillsHelp'
  },
  strokes: {
    style: 'stroke',
    title: 'stroke',
    add: 'addStroke',
    remove: 'removeStroke',
    mixed: 'mixedStrokesHelp'
  },
  effects: {
    style: 'effect',
    title: 'effects',
    add: 'addEffect',
    remove: 'removeEffect',
    mixed: 'mixedEffectsHelp'
  }
} as const satisfies Record<PropertyListKey, ListKind>
