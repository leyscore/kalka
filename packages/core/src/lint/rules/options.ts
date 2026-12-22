import type { RuleOptions } from '#core/lint/types'

/** A rule's numeric option, or the rule's own value when the settings leave it out. */
export function numberOption(options: RuleOptions, name: string, own: number): number {
  const value = options[name]
  return typeof value === 'number' ? value : own
}
