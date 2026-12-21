import type { PrimitiveProps } from 'reka-ui'

/** Attributes that are present, and empty, while the state they name is on: `data-mixed=""`. */
export type PresenceAttrs<State extends string> = { [Name in State as `data-${Name}`]?: '' }

/**
 * The presence attributes of a set of states. A state that is off keeps its key with `undefined`,
 * so spreading the result over a caller's attributes also clears one the caller left there.
 */
export function presenceAttrs<State extends string>(
  states: Record<State, boolean>
): PresenceAttrs<State> {
  const names = Object.keys(states) as State[]
  const attrs = names.map((name) => [`data-${name}`, states[name] ? '' : undefined])
  return Object.fromEntries(attrs) as PresenceAttrs<State>
}

/** The element a part renders and, for a real `<button>`, the type that keeps it out of forms. */
export function buttonElement({ as, asChild = false }: PrimitiveProps) {
  const type = as === 'button' && !asChild ? ('button' as const) : undefined
  return { as, asChild, type }
}
