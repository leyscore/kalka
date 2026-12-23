export type * from './model/component'
export type * from './model/effect'
export type * from './model/layout'
export type * from './model/library'
export * from './model/paint'
export type * from './model/source'
export type * from './model/stroke'
export type * from './model/text'
export * from './model/variable'
export type * from './model/vector'
export type {
  CSSDeclarations,
  MaskType,
  NodeType,
  NumericNodeProperty,
  SceneNode,
  SharedStyle,
  SharedStyleKind,
  SharedStyleType,
  Slant
} from './model/layer'
export type { NodeChangeObserver, SceneGraphEventHandlers, SceneGraphEvents } from './model/events'

export type DocumentColorSpace = 'srgb' | 'display-p3'

/**
 * Which Inter a document's text is laid out and drawn with: Figma lays text out with Inter 3.19,
 * so documents from Figma keep it; Kalka's own documents use Inter 4. Either way the family is
 * named `Inter`.
 */
export type InterVersion = '3.19' | '4'
