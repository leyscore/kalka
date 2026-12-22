import {
  DEFAULT_INTER_VERSION,
  type CharacterStyleOverride,
  type FontFamilyStyle,
  type InterVersion,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { isGenericFontFamily } from '@kalka/scene-graph/css'

import { DEFAULT_FONT_FAMILY } from '#core/constants'

import { transformTextCase } from './case'
import { weightToStyle } from './font/style'
import { fontFamilyKey } from './inter'

/** The fields of a text that say which faces it names. */
type FaceFields = Pick<SceneNode, 'type' | 'fontFamily' | 'fontWeight' | 'italic' | 'styleRuns'>

/** Faces by what they are called, so one named twice is kept once. */
type Faces = Map<string, FontFamilyStyle>

function addFaces(faces: Faces, node: FaceFields, interVersion: InterVersion): void {
  if (node.type !== 'TEXT') return
  const own: CharacterStyleOverride = {}
  for (const run of [own, ...node.styleRuns.map(({ style }) => style)]) {
    const weight = run.fontWeight ?? (node.fontWeight || 400)
    const family = run.fontFamily ?? (node.fontFamily || DEFAULT_FONT_FAMILY)
    // The browser draws a keyword family such as system-ui itself; there is no face to load.
    if (isGenericFontFamily(family)) continue
    const face = {
      family: fontFamilyKey(family, interVersion),
      style: weightToStyle(weight, run.italic ?? node.italic)
    }
    faces.set(`${face.family}\0${face.style}`, face)
  }
}

/**
 * The faces a text names, each once, by the family Kalka loads it under: in a document using
 * Figma's Inter 3.19, Inter is `INTER_3_FAMILY`.
 */
export function collectNodeFontFaces(
  node: FaceFields,
  interVersion: InterVersion = DEFAULT_INTER_VERSION
): FontFamilyStyle[] {
  const faces: Faces = new Map()
  addFaces(faces, node, interVersion)
  return [...faces.values()]
}

/** The text layers among some layers and everything in them. */
function* textLayers(graph: SceneGraph, ids: readonly string[]): Generator<SceneNode> {
  for (const id of ids) {
    const node = graph.getNode(id)
    if (node?.type === 'TEXT') yield node
    if (node) yield* textLayers(graph, node.childIds)
  }
}

/** The family and style of every face the text under some layers names. */
export function collectGraphFontKeys(
  graph: SceneGraph,
  nodeIds: readonly string[]
): Array<[family: string, style: string]> {
  const faces: Faces = new Map()
  for (const node of textLayers(graph, nodeIds)) addFaces(faces, node, graph.interVersion)
  return Array.from(faces.values(), ({ family, style }) => [family, style])
}

export interface GraphFontRequirements {
  /** Every character drawn, once, as the text's case draws it. */
  characters: string
  /** The text layers they are in. */
  nodes: SceneNode[]
}

/** What the fonts of the text under some layers have to draw. */
export function collectGraphFontRequirements(
  graph: SceneGraph,
  nodeIds: readonly string[]
): GraphFontRequirements {
  const nodes = [...textLayers(graph, nodeIds)]
  const drawn = nodes.map(({ text, textCase }) => transformTextCase(text, textCase))
  return { characters: [...new Set(drawn.join(''))].join(''), nodes }
}
