// The demo site's daily cap on page captures (`vite/page-reader-worker.ts`): each capture holds a
// browser from Cloudflare's Browser Run, whose time is billed past what the plan includes. Past
// the cap, `/api/capture` answers busy and Open from a URL falls back on the page reader.

/** The captures the demo serves in one UTC day, about 20 minutes of browser time. */
export const DAILY_CAPTURES = 40

/** The part of a Workers KV namespace the count needs. */
export interface CountStore {
  get: (key: string) => Promise<string | null>
  put: (key: string, value: string, options: { expirationTtl: number }) => Promise<void>
}

/** A day's count is kept two days, long enough to outlive the day in every time zone. */
const KEEP_SECONDS = 2 * 24 * 60 * 60

/**
 * Takes one capture from today's allowance; false once it is spent. KV is eventually consistent,
 * so captures started at the same moment in different places can pass the cap by a few.
 */
export async function takeCapture(
  store: CountStore,
  now: Date,
  cap = DAILY_CAPTURES
): Promise<boolean> {
  const key = `captures:${now.toISOString().slice(0, 10)}`
  const count = Number.parseInt((await store.get(key)) ?? '0', 10) || 0
  if (count >= cap) return false
  await store.put(key, String(count + 1), { expirationTtl: KEEP_SECONDS })
  return true
}
