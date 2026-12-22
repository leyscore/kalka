export const DAY_MS = 24 * 60 * 60 * 1000

/** The person's own calendar day at a moment, `2026-12-22`. */
export function dayOf(moment: number): string {
  const date = new Date(moment)
  const part = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}`
}

/** Noon of a day, which no change of the clock moves to another. */
export function dateOfDay(day: string): Date {
  return new Date(`${day}T12:00:00`)
}

/** The last `count` days up to `now`'s, oldest first. */
export function lastDays(count: number, now: number): string[] {
  const noon = dateOfDay(dayOf(now)).getTime()
  return Array.from({ length: count }, (_, index) => dayOf(noon - (count - 1 - index) * DAY_MS))
}
