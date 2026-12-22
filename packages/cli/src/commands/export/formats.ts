import { either } from '#cli/format'
import { io } from '#cli/headless'
import { stop } from '#cli/output'

import { FONT_POLICIES } from './font-policy'

/** Storybook writes a folder of stories, not a file, so the registry of formats lacks it. */
export const FORMAT_IDS = [...io.listExportFormats('node').map(({ id }) => id), 'storybook']

export function takesScale(format: string): boolean {
  return io.getFormat(format.toLowerCase())?.exportOptions?.scale ?? false
}

interface Choice {
  option: 'style' | 'html' | 'css' | 'assets' | 'fonts' | 'reset' | 'font-policy'
  /** What the option chooses, as an error names it. */
  name: string
  values: readonly string[]
  /** The one format that the option is for. */
  format?: string
}

const CHOICES: readonly Choice[] = [
  { option: 'style', name: 'JSX style', values: ['kalka', 'tailwind'], format: 'JSX' },
  { option: 'html', name: 'HTML mode', values: ['fragment', 'standalone'], format: 'HTML' },
  { option: 'css', name: 'HTML CSS output', values: ['inline', 'tailwind'], format: 'HTML' },
  { option: 'assets', name: 'HTML asset output', values: ['inline', 'external'], format: 'HTML' },
  { option: 'fonts', name: 'font output', values: ['assets', 'none'] },
  { option: 'reset', name: 'HTML reset', values: ['inline', 'file', 'none'], format: 'HTML' },
  { option: 'font-policy', name: 'font policy', values: [...FONT_POLICIES] }
]

/** The asked format, in upper case; ends the run when it, or an option of it, does not exist. */
export function checkedFormat(
  args: { format: string } & Partial<Record<Choice['option'], string>>
): string {
  if (!FORMAT_IDS.includes(args.format.toLowerCase())) {
    stop(`Invalid format "${args.format}". Use ${either(FORMAT_IDS)}.`)
  }
  const format = args.format.toUpperCase()
  for (const { option, name, values, format: only } of CHOICES) {
    const value = args[option]
    if (!value || (only && only !== format) || values.includes(value)) continue
    stop(`Invalid ${name} "${value}". Use ${either(values)}.`)
  }
  return format
}
