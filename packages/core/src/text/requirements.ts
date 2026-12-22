import {
  DEFAULT_INTER_VERSION,
  type CharacterStyleOverride,
  type FontFamilyStyle,
  type InterVersion,
  type NodeFields,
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

/** The fields that say what a text has its fonts draw. */
const FONT_FIELDS = [
  'type',
  'text',
  'textCase',
  'textLanguage',
  'fontFamily',
  'fontWeight',
  'italic',
  'styleRuns'
] as const

/** What a text has its fonts draw. */
export type FontText = NodeFields<(typeof FONT_FIELDS)[number]>

/** The ids of the text layers among some layers and everything in them, in document order. */
function textIds(graph: SceneGraph, ids: readonly string[]): string[] {
  const layers = new Map<string, NodeFields<'type' | 'childIds'>>()
  for (let level = ids; level.length > 0;) {
    const nodes = graph.readNodeFields(level, ['type', 'childIds'])
    for (const node of nodes) layers.set(node.id, node)
    level = nodes.flatMap(({ childIds }) => childIds)
  }
  const texts: string[] = []
  const visit = (id: string) => {
    const layer = layers.get(id)
    if (layer?.type === 'TEXT') texts.push(id)
    layer?.childIds.forEach(visit)
  }
  ids.forEach(visit)
  return texts
}

function fontTexts(graph: SceneGraph, nodeIds: readonly string[]): FontText[] {
  return graph.readNodeFields(textIds(graph, nodeIds), FONT_FIELDS)
}

/** The family and style of every face the text under some layers names. */
export function collectGraphFontKeys(
  graph: SceneGraph,
  nodeIds: readonly string[]
): Array<[family: string, style: string]> {
  const faces: Faces = new Map()
  for (const text of fontTexts(graph, nodeIds)) addFaces(faces, text, graph.interVersion)
  return Array.from(faces.values(), ({ family, style }) => [family, style])
}

export interface GraphFontRequirements {
  /** Every character drawn, once, as the text's case draws it. */
  characters: string
  /** The texts they are in. */
  texts: FontText[]
}

/** What the fonts of the text under some layers have to draw. */
export function collectGraphFontRequirements(
  graph: SceneGraph,
  nodeIds: readonly string[]
): GraphFontRequirements {
  const texts = fontTexts(graph, nodeIds)
  const drawn = new Set<string>()
  for (const { text, textCase } of texts)
    for (const character of transformTextCase(text, textCase)) drawn.add(character)
  return { characters: [...drawn].join(''), texts }
}

/** Drops the pictures of the text under some layers, drawn before its fonts were there. */
export function clearTextPictures(graph: SceneGraph, nodeIds: readonly string[]): void {
  for (const { id, textPicture } of graph.readNodeFields(textIds(graph, nodeIds), ['textPicture']))
    if (textPicture) graph.setNodeFieldsRaw(id, { textPicture: null })
}
