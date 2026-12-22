const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** Past this many days a file is found by its date rather than by how long ago it was. */
const RECENT_DAYS = 7

const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0)

/**
 * When a file last changed, as people say it: "2 hours ago", "yesterday", then the day. Days are
 * the calendar's, so a file of last night is yesterday's in the morning.
 */
export function whenChanged(time: number, locale: string, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY)
  if (time > now || days >= RECENT_DAYS)
    return new Date(time).toLocaleDateString(locale, { dateStyle: 'medium' })

  const ago = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (days > 0) return ago.format(-days, 'day')
  const passed = now - time
  if (passed < MINUTE) return ago.format(0, 'second')
  return passed < HOUR
    ? ago.format(-Math.floor(passed / MINUTE), 'minute')
    : ago.format(-Math.floor(passed / HOUR), 'hour')
}
