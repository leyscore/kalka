import { formatNumber } from '@/app/i18n/number'

import type { DesignIssue } from './issue'

/** Reads the values a rule leaves with what it found; null for one it did not leave. */
export class Facts {
  constructor(private readonly data: DesignIssue['data']) {}

  text(name: string): string | null {
    const value = this.data?.[name]
    return typeof value === 'string' ? value : null
  }

  count(name: string): number | null {
    const value = this.data?.[name]
    return typeof value === 'number' ? value : null
  }

  /** A number the way the interface writes it. */
  number(name: string): string | null {
    const value = this.count(name)
    return value === null ? null : formatNumber(value)
  }

  pixels(name: string): string | null {
    const value = this.number(name)
    return value === null ? null : `${value} px`
  }
}

/** A layer's place and size, under the letters that design tools use in every language. */
export const GEOMETRY_LETTERS = new Map([
  ['x', 'X'],
  ['y', 'Y'],
  ['width', 'W'],
  ['height', 'H']
])

/** The end of a variable's name, which tells enough beside its color: `Blue/600`. */
export function shortVariableName(name: string): string {
  return name.split('/').slice(-2).join('/')
}
