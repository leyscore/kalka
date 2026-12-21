import type { TextCase } from '@kalka/scene-graph'

const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu

const upper = (text: string) => text.toLocaleUpperCase()
const lower = (text: string) => text.toLocaleLowerCase()

const CASES: Partial<Record<TextCase, (text: string) => string>> = {
  UPPER: upper,
  LOWER: lower,
  TITLE: (text) => text.replaceAll(WORD, ([first, ...rest]) => upper(first) + lower(rest.join('')))
}

/** A text as its case draws it; the layer keeps the text as it was typed. */
export function transformTextCase(text: string, textCase: TextCase): string {
  return CASES[textCase]?.(text) ?? text
}
