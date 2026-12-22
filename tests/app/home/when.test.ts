import { describe, expect, test } from 'bun:test'

import { whenChanged } from '@/app/home/when'

const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 10, day, hour, minute).getTime()

describe('when a file changed', () => {
  const now = at(20, 9, 30)
  const when = (time: number, locale = 'en') => whenChanged(time, locale, now)

  test('the same day counts minutes, then hours', () => {
    expect(when(now - 20_000)).toBe('now')
    expect(when(at(20, 9, 10))).toBe('20 minutes ago')
    expect(when(at(20, 7))).toBe('2 hours ago')
  })

  test('last night is yesterday, whatever the hours between', () => {
    expect(when(at(19, 23, 50))).toBe('yesterday')
    expect(when(at(17, 12), 'fr')).toBe('il y a 3 jours')
  })

  test('past a week, or with a clock ahead of this one, it is the date', () => {
    expect(when(at(13, 12))).toBe('Nov 13, 2026')
    expect(when(at(21, 12))).toBe('Nov 21, 2026')
  })
})
