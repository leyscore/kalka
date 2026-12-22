/** A cell on one line, with the signs that would end it or start HTML written out. */
const cell = (text: string) =>
  text.replaceAll(/\s+/g, ' ').replaceAll('|', '\\|').replaceAll('<', '&lt;').trim()

/** Code in a cell: only what ends the cell needs escaping there. */
export const code = (text: string) => `\`${text}\``

const line = (cells: readonly string[]) => `| ${cells.join(' | ')} |`

/** A Markdown table. Cells of code and keys stay as they are; the rest is escaped. */
export function table(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const written = rows.map((row) =>
    line(row.map((text) => (/^(?:`|<kbd>)/.test(text) ? text.replaceAll('|', '\\|') : cell(text))))
  )
  return [line(head), line(head.map(() => '---')), ...written].join('\n')
}
