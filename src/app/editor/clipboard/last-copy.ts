import type { ClipboardPayload } from '@kalka/core/editor'

import { isDesignClipboardHTML } from './html'

/**
 * The last copy made here. It has what the computer's clipboard cannot hold, such as the exact
 * layers, and stands in for a clipboard that cannot be read.
 */
let lastCopy: ClipboardPayload | null = null

export function rememberCopy(copy: ClipboardPayload): void {
  lastCopy = copy
}

export function forgetCopy(): void {
  lastCopy = null
}

export function lastCopiedHTML(): string {
  return lastCopy?.html ?? ''
}

/** Copied layers as Figma writes them: what they are, then the layers, both in Base64. */
const FIGMA_COPY = /\(figmeta\)(.*?)\(\/figmeta\)[^]*?\(figma\)([^]*?)\(\/figma\)/

/** What tells one copy from another, however the browser has rewritten the HTML around it. */
function layersIn(html: string): string | null {
  const [, about, layers] = FIGMA_COPY.exec(html) ?? []
  return about && layers ? `${about}:${layers}` : null
}

/** The layers of the last copy, if `html` is that copy. */
export function snapshotOf(html: string): ClipboardPayload['snapshot'] {
  if (!html || !lastCopy?.snapshot) return undefined
  if (html === lastCopy.html) return lastCopy.snapshot
  const layers = layersIn(html)
  return layers !== null && layers === layersIn(lastCopy.html) ? lastCopy.snapshot : undefined
}

/** What the computer's clipboard holds. */
export interface ClipboardContents {
  html: string
  text: string
}

/**
 * The layers to paste, as HTML. The last copy stands in for a clipboard that cannot be read, or
 * that kept only its text; anything else on the clipboard is newer than it.
 */
export function designHTML(contents: ClipboardContents | null): string | null {
  if (contents && isDesignClipboardHTML(contents.html)) return contents.html
  const isLastCopy = !contents || (contents.text !== '' && contents.text === lastCopy?.plainText)
  const html = isLastCopy ? lastCopiedHTML() : ''
  return isDesignClipboardHTML(html) ? html : null
}
