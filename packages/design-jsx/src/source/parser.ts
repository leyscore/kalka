import type { Parser } from '@lezer/common'
import { parser } from '@lezer/javascript'

/** Reads one JSX expression, recovering from errors, without running anything. */
export const designJSXParser: Parser = parser.configure({ top: 'SingleExpression', dialect: 'jsx' })
