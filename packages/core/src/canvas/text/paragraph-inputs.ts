import type { SceneNode } from '@kalka/scene-graph'

/**
 * Every field of a layer its paragraph is built from. `ParagraphNode` only has these, so a
 * builder that reads another does not compile, and the text cache compares exactly these.
 */
const SHAPING_KEYS = [
  'text',
  'textCase',
  'textLanguage',
  'textDirection',
  'styleRuns',
  'fontFamily',
  'fontWeight',
  'italic',
  'fontSize',
  'fontFeatures',
  'fontVariations',
  'lineHeight',
  'letterSpacing',
  'leadingTrim',
  'maxLines',
  'textTruncation',
  'textAutoResize',
  'textAlignHorizontal',
  'textDecoration',
  'textDecorationFills',
  'textDecorationStyle',
  'textDecorationThickness'
] as const satisfies readonly (keyof SceneNode)[]

const BOX_KEYS = ['width', 'height'] as const satisfies readonly (keyof SceneNode)[]

export const PARAGRAPH_INPUT_KEYS = [...SHAPING_KEYS, ...BOX_KEYS] as const

export type ParagraphNode = Pick<SceneNode, (typeof PARAGRAPH_INPUT_KEYS)[number]>
export type ParagraphInput = ParagraphNode[keyof ParagraphNode]

/**
 * The inputs that decide which glyphs text needs and how big it is at a given width. Its box
 * only counts when the text is cut to fit it; otherwise a resize leaves both as they were.
 */
export function shapingInputs(node: ParagraphNode): ParagraphInput[] {
  const keys = node.textTruncation === 'ENDING' ? PARAGRAPH_INPUT_KEYS : SHAPING_KEYS
  return keys.map((key) => node[key])
}

/** Whether an edit to `keys` touches shaping in a way comparing `shapingInputs` could miss. */
export function changesShaping(keys: readonly (keyof SceneNode)[]): boolean {
  return SHAPING_KEYS.some((key) => keys.includes(key))
}
