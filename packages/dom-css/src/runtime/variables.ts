import type { DesignStyleDeclaration } from '../types'

/** A `var()` with no other in its fallback, which has at most two calls inside one another. */
export const VARIABLE =
  /var\(\s*(--[^\s,()]+)\s*(?:,((?:(?!var\()[^()]|\((?:(?!var\()[^()]|\([^()]*\))*\))*))?\)/g

/**
 * A value as `variables` make it, where no browser works it out: a variable may stand for another,
 * and one that is not set, or that stands for itself, leaves its fallback, or nothing.
 */
export function resolveVariables(
  value: string,
  variables: DesignStyleDeclaration,
  within: readonly string[] = []
): string {
  const put = (_: string, name: string, fallback = '') => {
    const set = within.includes(name) ? undefined : variables[name]
    return set === undefined
      ? fallback.trim()
      : resolveVariables(set, variables, [...within, name]).trim()
  }
  let [read, filled] = [value, value.replace(VARIABLE, put)]
  // One in the fallback of another is filled in first.
  while (filled !== read) [read, filled] = [filled, filled.replace(VARIABLE, put)]
  return read
}
