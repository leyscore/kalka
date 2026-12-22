import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { fontManager } from '#core/text/fonts'

import { FIXTURES } from './paths'
import { firstPageId } from './scene'

/** A text layer on the page of a document of its own, saying what `text` says. */
export function textLayer(text: string, props: Partial<SceneNode> = {}): SceneNode {
  const graph = new SceneGraph()
  return graph.createNode('TEXT', firstPageId(graph), { text, ...props })
}

/** Loads a font of `tests/fixtures/fonts` as a face of `family`. */
export async function loadFixtureFont(family: string, file: string, style = 'Regular') {
  fontManager.markLoaded(family, style, await Bun.file(`${FIXTURES}/fonts/${file}`).arrayBuffer())
}

/** Loads the Inter that ships with Kalka as a face of `family`. */
export async function loadInter(family = 'Inter', style = 'Regular') {
  fontManager.markLoaded(family, style, await fontManager.fetchBundledFont('/Inter-Regular.ttf'))
}
