/** `value`, which the test cannot go on without. */
export function expectDefined<T>(value: T, what: string): NonNullable<T> {
  if (value === null || value === undefined) throw new Error(`Expected ${what}`)
  return value
}
