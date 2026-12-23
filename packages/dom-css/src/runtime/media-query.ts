/** `rem` and `em` of a media query in pixels, which no page can change. */
const EM = 16

/** What the window of a design on a screen, with nothing asked of it, says of each feature. */
const FEATURES: Readonly<Record<string, string>> = {
  'prefers-color-scheme': 'light',
  'prefers-reduced-motion': 'no-preference',
  'prefers-contrast': 'no-preference',
  'forced-colors': 'none',
  hover: 'hover',
  'any-hover': 'hover',
  pointer: 'fine',
  'any-pointer': 'fine'
}

const LENGTH = String.raw`([\d.]+)(px|r?em)?`
const NAMED = new RegExp(String.raw`^(min|max)-width\s*:\s*${LENGTH}$`)
const AFTER = new RegExp(String.raw`^width\s*([<>]=?|=)\s*${LENGTH}$`)
const BEFORE = new RegExp(String.raw`^${LENGTH}\s*([<>]=?)\s*width(?:\s*([<>]=?)\s*${LENGTH})?$`)

const pixels = (size: string, unit?: string) =>
  Number.parseFloat(size) * (unit === undefined || unit === 'px' ? 1 : EM)

function compares(a: number, operator: string, b: number): boolean {
  if (operator === '<') return a < b
  if (operator === '<=') return a <= b
  if (operator === '>') return a > b
  return operator === '>=' ? a >= b : a === b
}

/** Whether one test in brackets holds; one this does not know is taken to. */
function holds(test: string, width: number): boolean {
  const named = NAMED.exec(test)
  if (named) return compares(width, named[1] === 'min' ? '>=' : '<=', pixels(named[2], named[3]))
  const after = AFTER.exec(test)
  if (after) return compares(width, after[1], pixels(after[2], after[3]))
  const before = BEFORE.exec(test)
  if (before) {
    const [, size, unit, operator, next, limit, limitUnit] = before
    return (
      compares(pixels(size, unit), operator, width) &&
      (next === undefined || compares(width, next, pixels(limit, limitUnit)))
    )
  }
  const [name, value] = test.split(':').map((part) => part.trim())
  return value === undefined || !(name in FEATURES) || FEATURES[name] === value
}

/** Whether `@media` rules with this condition apply on a screen, in a window this wide. */
export function mediaApplies(condition: string, width: number): boolean {
  return condition
    .toLowerCase()
    .split(',')
    .some((query) => {
      const [, not, type, tests] =
        /^\s*(?:(not)\s+|only\s+)?([a-z]+)?\s*(?:and\s+)?(.*)$/s.exec(query) ?? []
      const applies =
        (type === undefined || type === 'screen' || type === 'all') &&
        Array.from(tests.matchAll(/\(([^()]*)\)/g), ([, test]) => test.trim()).every((test) =>
          holds(test, width)
        )
      return not === undefined ? applies : !applies
    })
}
