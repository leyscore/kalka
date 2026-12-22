import { tokenStylesheet, type TokenStylesheetFormat } from '#dom-css/tokens/stylesheet'
import type { DesignDocument } from '#dom-css/types'

import { prettyCSS } from '../pretty'
import { HTML_TAG_RESET_CSS } from '../tag-reset'

/** The file a page's reset goes in when it has one of its own. */
export const RESET_FILE = 'reset.css'

/** What a page that is only the design starts from. */
export const PAGE_RESET_CSS = [
  '*,*::before,*::after{box-sizing:border-box}',
  'html,body{margin:0;padding:0}',
  'body{font-family:system-ui,sans-serif;background:#fff}',
  HTML_TAG_RESET_CSS
].join('')

/** A stylesheet as it is written out: on one line, or laid out to read. */
export const printedCSS = (css: string, pretty: boolean) => (pretty && css ? prettyCSS(css) : css)

export const styleTag = (css: string) => `<style>${css}</style>`

/**
 * The stylesheet for the tokens the document references, in the format the page needs: plain
 * custom properties for inline styles, `@theme` for Tailwind, so token utilities compile.
 */
export async function usedTokensCSS(
  { tokens, sourceGraph }: DesignDocument,
  format: TokenStylesheetFormat
): Promise<string> {
  if (!sourceGraph || !tokens?.used.size) return ''
  const declared = tokens.stylesheetVariables()
  const include = ({ id }: { id: string }) => declared.has(id)
  return (await tokenStylesheet(sourceGraph, { format, include })).css
}

/** The rules of Tailwind that some classes use, by the theme `tokens` adds to. */
export async function tailwindCSS(classes: string[], tokens: string): Promise<string> {
  if (classes.length === 0) return ''
  // Only a page with Tailwind loads it, and never one exported in a browser, which has no files.
  const { compile } = await import('tailwindcss')
  const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises')
  const read = (url: string) => readFile(new URL(url), 'utf8')
  const [theme, utilities] = await Promise.all([
    read(import.meta.resolve('tailwindcss/theme.css')),
    read(import.meta.resolve('tailwindcss/utilities.css'))
  ])
  return (await compile([theme, tokens, utilities].join('\n'))).build(classes)
}
