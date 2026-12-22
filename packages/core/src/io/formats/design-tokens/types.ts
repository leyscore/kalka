/**
 * Design tokens in the W3C format (DTCG 2025.10), as Kalka reads and writes them: a token file
 * for each mode of a collection, a file of styles, and a resolver that says how they combine.
 */

/** What Kalka writes as a token's `$type`. `string` is not DTCG's; Figma reads and writes it. */
export type DesignTokenType =
  | 'color'
  | 'dimension'
  | 'duration'
  | 'number'
  | 'fontFamily'
  | 'fontWeight'
  | 'string'
  | 'typography'
  | 'shadow'

export interface DesignToken {
  $type: DesignTokenType
  $value: unknown
  $description?: string
  $extensions?: Record<string, unknown>
}

/** A group, or a whole file: tokens and groups by name, beside properties that start with `$`. */
export type DesignTokenGroup = { [name: string]: unknown }

export interface DesignTokenFile {
  /** Relative to the folder the export is saved in. */
  path: string
  content: DesignTokenGroup
}

/** Why something was left out of an export, naming it as the document does. */
export type DesignTokenIssue =
  | {
      kind: 'missing-value' | 'missing-alias' | 'unsupported-expression'
      collection: string
      mode: string
      token: string
    }
  | { kind: 'duplicate-path'; collection: string; token: string }
  | { kind: 'unsupported-effect'; style: string }

const VALUE_PROBLEMS = {
  'missing-value': 'has no value in this mode',
  'missing-alias': 'points at a variable that is gone',
  'unsupported-expression': 'is an expression Kalka cannot compute'
} as const

/** An issue in a sentence, for the CLI and the tools agents use. */
export function designTokenIssueMessage(issue: DesignTokenIssue): string {
  switch (issue.kind) {
    case 'unsupported-effect':
      return `${issue.style}: an effect style with no visible shadow has no token`
    case 'duplicate-path':
      return `${issue.collection}: ${issue.token} has the same token path as another variable`
    default: {
      const { kind, collection, mode, token } = issue
      return `${collection} / ${mode}: ${token} ${VALUE_PROBLEMS[kind]}`
    }
  }
}

/** The `$extensions` key for what Kalka keeps about a token that DTCG has no place for. */
export const KALKA_EXTENSION = 'design.kalka'

/** The same key in files saved before the app was named Kalka. */
const FORMER_EXTENSION = 'dev.openpencil'

export function kalkaExtension(extensions: Record<string, unknown> | undefined): unknown {
  return extensions && (extensions[KALKA_EXTENSION] ?? extensions[FORMER_EXTENSION])
}

/** The only `version` a DTCG 2025.10 resolver can have. */
export const RESOLVER_VERSION = '2025-11-01'
