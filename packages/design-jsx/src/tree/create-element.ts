/** An element before its components have been called. */
export interface DesignElement {
  type: string | DesignComponent
  props: Record<string, unknown>
}

/** A function that draws elements from its props, as components in a JSX string are. */
export type DesignComponent = (props: Record<string, unknown>) => unknown

/** The function JSX compiles to. Children win over a `children` prop and are always a list. */
export function createElement(
  type: DesignElement['type'],
  props: Record<string, unknown> | null,
  ...children: unknown[]
): DesignElement {
  const inside = children.flat()
  return { type, props: { ...props, children: inside.length === 0 ? undefined : inside } }
}
