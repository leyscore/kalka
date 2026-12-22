import {
  node,
  type BaseProps,
  type ComponentProps,
  type InstanceProps,
  type TreeChild,
  type TreeNode
} from './tree'

/** An element as a function: JSX calls it with props, plain code can also list children. */
export type ElementFunction<Props> = (props: Props, ...children: TreeChild[]) => TreeNode

export function elementFunction<Props extends Record<string, unknown>>(
  type: string
): ElementFunction<Props> {
  return (props, ...children) => node(type, children.length === 0 ? props : { ...props, children })
}

export type StarProps = BaseProps & { points?: number; innerRadius?: number }
export type PolygonProps = BaseProps & { pointCount?: number }

export const Frame = elementFunction<BaseProps>('frame')
export const Text = elementFunction<BaseProps>('text')
export const Rectangle = elementFunction<BaseProps>('rectangle')
export const Ellipse = elementFunction<BaseProps>('ellipse')
export const Line = elementFunction<BaseProps>('line')
export const Star = elementFunction<StarProps>('star')
export const Polygon = elementFunction<PolygonProps>('polygon')
export const Vector = elementFunction<BaseProps>('vector')
export const Group = elementFunction<BaseProps>('group')
export const Section = elementFunction<BaseProps>('section')
export const Component = elementFunction<ComponentProps>('component')
export const ComponentSet = elementFunction<ComponentProps>('component-set')
export const Instance = elementFunction<InstanceProps>('instance')

export { Frame as Page, Frame as View, Rectangle as Rect }
