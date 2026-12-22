import type { PolygonProps, StarProps } from './components'
import { FRAGMENT, node, type BaseProps, type InstanceProps, type TreeNode } from './tree'

type PlainElement =
  | 'frame'
  | 'text'
  | 'rectangle'
  | 'ellipse'
  | 'line'
  | 'vector'
  | 'group'
  | 'section'
  | 'component'
  | 'component-set'

export namespace JSX {
  export type Element = TreeNode

  export interface IntrinsicElements extends Record<PlainElement, BaseProps> {
    star: StarProps
    polygon: PolygonProps
    instance: BaseProps & Pick<InstanceProps, 'component' | 'componentId' | 'of'>
  }

  /** Names the prop that holds what is written between the tags. */
  export interface ElementChildrenAttribute {
    children: unknown
  }
}

/** What the compiler calls for each element, with its children among the props. */
export function jsx(type: string | ((props: BaseProps) => TreeNode), props: BaseProps): TreeNode {
  return typeof type === 'string' ? node(type, props) : type(props)
}

export { jsx as jsxDEV, jsx as jsxs }

/** `<>…</>`: siblings without a layer around them, as in `renderJSX` strings. */
export const Fragment = (props: { children?: unknown }): TreeNode => node(FRAGMENT, props)
