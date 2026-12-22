import type { BooleanArgDef, StringArgDef } from 'citty'

/**
 * How commands declare what they take. Each builder keeps the exact type of what it is given, so
 * a command's `args` know which options may be missing.
 */

type StringExtras = Pick<StringArgDef, 'alias' | 'default'>
type FlagExtras = Pick<BooleanArgDef, 'alias' | 'default'>

/** `--name value`. */
export const option = <const More extends StringExtras>(
  description: string,
  more?: More
) => ({ type: 'string', description, ...more }) as { type: 'string'; description: string } & More

/** `--name value`, which the command does not run without. */
export const neededOption = <const More extends Pick<StringExtras, 'alias'>>(
  description: string,
  more?: More
) => ({ ...option(description, more), required: true }) as const

/** `--name`, and `--no-name` to turn off one that is on by default. */
export const flag = <const More extends FlagExtras>(
  description: string,
  more?: More
) => ({ type: 'boolean', description, ...more }) as { type: 'boolean'; description: string } & More

/** A value given by its place on the command line, without a name. */
export const input = (description: string) =>
  ({ type: 'positional', description, required: true }) as const

export const optionalInput = (description: string) =>
  ({ type: 'positional', description, required: false }) as const
