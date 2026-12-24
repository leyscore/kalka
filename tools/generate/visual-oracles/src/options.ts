import type { StringArgDef } from 'citty'

/** A folder for an operation's images and reports. */
export const outputOption = (folder: string) =>
  ({
    type: 'string',
    alias: 'o',
    default: folder,
    description: 'Folder for the images and reports'
  }) satisfies StringArgDef

export const REQUIRED_OUTPUT = {
  type: 'string',
  required: true,
  description: 'Folder for the images and reports'
} satisfies StringArgDef

export function numberOption(name: string, value: string, { above = 0, upTo = Infinity } = {}) {
  const number = Number(value)
  if (value.trim() !== '' && number > above && number <= upTo) return number
  const limit = Number.isFinite(upTo) ? ` and at most ${upTo}` : ''
  throw new Error(`--${name} must be a number above ${above}${limit}, not "${value}"`)
}

export const printJSON = (value: unknown) => console.log(JSON.stringify(value, null, 2))

export async function writeJSON(file: string, value: unknown): Promise<void> {
  await Bun.write(file, `${JSON.stringify(value, null, 2)}\n`)
}
