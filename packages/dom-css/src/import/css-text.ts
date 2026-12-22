/** Joins stylesheets in cascade order; undefined when none has anything in it. */
export function mergeCSSText(...sheets: Array<string | null | undefined>): string | undefined {
  const written = sheets.flatMap((sheet) => sheet?.trim() || [])
  return written.length > 0 ? written.join('\n') : undefined
}
