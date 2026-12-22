/** Design JSX: layers as code. `@kalka/core/design-jsx` renders it with the app's own engine. */

// The language: its elements, the values their props take, and what it is all called.
export {
  Component,
  ComponentSet,
  Ellipse,
  Frame,
  Group,
  Instance,
  Line,
  Page,
  Polygon,
  Rect,
  Rectangle,
  Section,
  Star,
  Text,
  Vector,
  View
} from './components'
export * from './behaviours/elements'
export * from './values/effects'
export {
  angularGradient,
  diamondGradient,
  gradient,
  linearGradient,
  radialGradient,
  solid,
  type GradientPaintOptions,
  type PaintColor,
  type PaintStop,
  type SolidPaintOptions
} from './values/paints'
export { defineVars, designVar, isVariable, type DesignVariable, type VarDef } from './values/vars'
export {
  DESIGN_JSX_ELEMENTS,
  DESIGN_JSX_HELPERS,
  DESIGN_JSX_PROPERTIES,
  DESIGN_JSX_PROPERTY_ALIASES,
  DESIGN_JSX_STYLE_KEYS,
  DESIGN_JSX_SUPPORTED_PROPERTIES,
  DESIGN_JSX_SUPPORTED_PROPERTY_NAMES,
  designJSXProp,
  designJSXPropertyNames,
  INTRINSIC_ELEMENTS,
  type DesignJSXElementDefinition,
  type DesignJSXHelperDefinition,
  type DesignJSXPropertyDefinition,
  type DesignJSXStyleKey
} from './schema'
export * from './reference'

// The trees it makes.
export { createElement } from './tree/create-element'
export {
  isTreeNode,
  node,
  resolveToTree,
  type BaseProps,
  type ComponentProps,
  type InstanceProps,
  type PaintProp,
  type StyleProps,
  type TextProps,
  type TreeNode
} from './tree'

// Reading it.
export { parseJSXAttributes, type JSXAttributeSource } from './source/attributes'
export { buildComponent } from './source/evaluate'
export * from './source/transform'
export * from './streaming'

// Drawing it, and folding what was drawn into the layers that were there.
export { createDesignJSXRenderer, type DesignJSXRenderer } from './render'
export { jsxNodeFields, type JSXNodeFields } from './render/node-fields'
export type { RenderOptions } from './render/options'
export type { RenderResult } from './render/scene'
export type { ArtworkPlacement, DesignJSXServices, SVGSource } from './render/services'
export { reconcileRenderedLayers } from './reconcile'

// Writing it from layers.
export * from './export'
