/** How copied layers are set apart in HTML. A browser may escape the ones Figma writes. */
const LAYERS = [
  ['<!--(kalka)', '(/kalka)-->'],
  ['<!--(figma)', '(/figma)-->'],
  ['&lt;!--(figma)', '(/figma)--&gt;']
] as const

/** Whether HTML from the clipboard holds layers, copied here or in Figma. */
export function isDesignClipboardHTML(html: string): boolean {
  return LAYERS.some(([opening, closing]) => {
    const start = html.indexOf(opening)
    return start !== -1 && html.includes(closing, start + opening.length)
  })
}
