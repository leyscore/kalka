import { useLocalStorage } from '@vueuse/core'

/** The day starts here rather than at midnight, so a late evening is not the next morning. */
const FIRST_HOUR = 5

/** The last day the morning's agents worked, on this computer. */
const lastDay = useLocalStorage('kalka:automatic-agents-day', '')

/** The day `now` belongs to, as `2026-12-22`, starting at five in the morning. */
export function workingDay(now = new Date()): string {
  const day = new Date(now)
  day.setHours(day.getHours() - FIRST_HOUR)
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-')
}

/** The morning is taken for today: its agents worked, or were set up during the day. */
export function skipThisMorning(): void {
  lastDay.value = workingDay()
}

export function isMorningDue(): boolean {
  return lastDay.value !== workingDay()
}
