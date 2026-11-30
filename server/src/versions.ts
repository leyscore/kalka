/**
 * Which of a file's automatic versions stay. Self-contained (no imports), so the rules can be
 * tested without a server: see test/limits.mjs.
 *
 * - `retentionDays`: automatic versions older than this go; null keeps them whatever their age.
 * - `maxAuto`: only the latest so many stay; null removes the cap, and the versions are thinned
 *   as they age instead, so history reaches back as far as retention allows without a file
 *   keeping a copy of itself for every half hour it was ever edited.
 *
 * Named versions, and those kept before a restore, are never part of this.
 */
export interface VersionPolicy {
  retentionDays: number | null
  maxAuto: number | null
}

export const DEFAULT_MAX_AUTO_VERSIONS = 50
/** A self-hosted server's default: the latest 50, whatever their age. */
export const DEFAULT_VERSION_POLICY: VersionPolicy = { retentionDays: null, maxAuto: DEFAULT_MAX_AUTO_VERSIONS }

const DAY = 24 * 60 * 60 * 1000
const WEEK = 7 * DAY
/** Without a cap: every version of the last two days, then the last of each day (UTC)… */
export const THIN_TO_DAILY_AFTER_MS = 2 * DAY
/** …and past ninety days, the last of each week (Monday to Sunday, UTC). */
export const THIN_TO_WEEKLY_AFTER_MS = 90 * DAY

export interface AutoVersion {
  id: string
  createdAt: number
}

/** The ids of the automatic versions the policy no longer keeps. */
export function staleAutoVersions(versions: readonly AutoVersion[], policy: VersionPolicy, now: number): string[] {
  const newestFirst = [...versions].sort((a, b) => b.createdAt - a.createdAt)
  const oldest = policy.retentionDays === null ? null : now - policy.retentionDays * DAY
  const stale: string[] = []
  const days = new Set<number>()
  const weeks = new Set<number>()
  let kept = 0
  for (const version of newestFirst) {
    if (oldest !== null && version.createdAt < oldest) {
      stale.push(version.id)
      continue
    }
    if (policy.maxAuto !== null) {
      if (kept >= policy.maxAuto) stale.push(version.id)
      else kept++
      continue
    }
    const age = now - version.createdAt
    if (age <= THIN_TO_DAILY_AFTER_MS) continue
    // 1 January 1970 was a Thursday: three days earlier starts a Monday-to-Sunday week.
    const weekly = age > THIN_TO_WEEKLY_AFTER_MS
    const seen = weekly ? weeks : days
    const bucket = weekly ? Math.floor((version.createdAt + 3 * DAY) / WEEK) : Math.floor(version.createdAt / DAY)
    if (seen.has(bucket)) stale.push(version.id)
    else seen.add(bucket)
  }
  return stale
}
