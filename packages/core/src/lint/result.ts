import type { LintMessage, LintResult } from './types'

/** A check's messages with how many there are of each severity. */
export function lintResult(messages: LintMessage[]): LintResult {
  const result: LintResult = { messages, errorCount: 0, warningCount: 0, infoCount: 0 }
  for (const { severity } of messages) result[`${severity}Count`]++
  return result
}
