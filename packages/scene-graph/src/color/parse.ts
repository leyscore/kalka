import { parse, type Color } from 'culori'

/**
 * What culori reads in `input`, undefined when it is no color. culori throws rather than answering
 * on a function it does not know with one argument, like `blur(3px)` or `calc(1px)`, and a value a
 * layer keeps from written CSS can be any of them.
 */
export function parseCSSColor(input: string): Color | undefined {
  try {
    return parse(input)
  } catch {
    return undefined
  }
}
