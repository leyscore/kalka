import type { PrototypeDevice, SceneGraph } from '@kalka/scene-graph'

import { applySampleFill, planSampleFill } from '#core/editor/sample-data'

import type { PresentVariables } from './variables'

/**
 * Who a prototype is seen as, from the presenter's "View as" menu. The document never changes:
 * the presenter shows its private copy of each screen this way.
 * - `new`: a first visit, lists empty and counts at zero;
 * - `loaded`: a busy account, lists full of examples and large counts;
 * - `dark`: each collection in its dark mode;
 * - `mobile`: a phone's width.
 */
export const PLAY_PERSONAS = ['default', 'new', 'loaded', 'dark', 'mobile'] as const
export type PlayPersona = (typeof PLAY_PERSONAS)[number]

const DARK_MODE = /dark|sombre|nuit|night|dunkel|oscuro|scuro|ciemny|тёмн|темн|暗|ダーク/i

/** The phone a `mobile` persona is seen on when the page has none. */
export const PERSONA_PHONE: PrototypeDevice = {
  presetIdentifier: 'IPHONE_16',
  size: { x: 393, y: 852 },
  rotation: 'NONE'
}

/** Each collection's dark mode, by collection id; empty when the document has none. */
export function darkModes(graph: SceneGraph): Record<string, string> {
  const modes: Record<string, string> = {}
  for (const collection of graph.variableCollections.values()) {
    const dark = collection.modes.find((mode) => DARK_MODE.test(mode.name))
    if (dark && dark.modeId !== collection.defaultModeId) modes[collection.id] = dark.modeId
  }
  return modes
}

/** Whether the persona can show anything in this document: dark needs a dark mode. */
export function personaAvailable(graph: SceneGraph, persona: PlayPersona): boolean {
  return persona !== 'dark' || Object.keys(darkModes(graph)).length > 0
}

/** The variables a screen shows as the persona, over those the prototype set. */
export function personaVariables(
  graph: SceneGraph,
  variables: PresentVariables | undefined,
  persona: PlayPersona | undefined
): PresentVariables | undefined {
  if (persona !== 'dark') return variables
  const modes = darkModes(graph)
  if (Object.keys(modes).length === 0) return variables
  // Modes the prototype switched to win: a toggle in the design still works.
  return { values: variables?.values ?? {}, modes: { ...modes, ...variables?.modes } }
}

/**
 * A screen's private copy as the persona sees it: the content of a first visit or of a busy
 * account, or the screen at a phone's width.
 */
export function applyPersona(
  graph: SceneGraph,
  rootId: string,
  persona: PlayPersona | undefined,
  options: { locale?: string; width?: number } = {}
): void {
  if (persona === 'new' || persona === 'loaded') {
    const scenario = persona === 'new' ? 'empty' : 'loaded'
    applySampleFill(
      graph,
      planSampleFill(graph, [rootId], { scenario, seed: 1, locale: options.locale })
    )
  }
  if (persona === 'mobile' && options.width) {
    const root = graph.getNode(rootId)
    if (root && root.width > options.width) graph.updateNode(rootId, { width: options.width })
  }
}
