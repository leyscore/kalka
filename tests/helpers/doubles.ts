/**
 * Passes an object that has only what a test needs off as the whole thing, such as an open editor
 * or a part of CanvasKit. Nothing checks that enough of it is there: the test fails if not.
 */
export function asDouble<T>(double: object): T {
  return double as T
}
