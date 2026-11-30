import * as v from 'valibot'

/**
 * How much each member's agents use the relay: `tools/call` requests counted per week, with an
 * optional weekly limit. A self-hosted server sets none; a host that runs many tenants gives each
 * its own with `KALKA_MCP_WEEKLY_CALLS`. The table lives in the directory; these helpers run
 * inside it. Kept free of the server's other modules so the rules can be tested without a
 * server: see test/limits.mjs.
 */
export const USAGE_SCHEMA = `
CREATE TABLE IF NOT EXISTS agent_usage (
  user_id TEXT NOT NULL,
  week INTEGER NOT NULL,
  calls INTEGER NOT NULL,
  PRIMARY KEY (user_id, week)
);
`

const DAY = 24 * 60 * 60 * 1000
const WEEK = 7 * DAY
/** Past weeks stay this long, for whoever reads usage after the fact. */
const KEPT_WEEKS = 12

/** What the limits read and write: the directory's SqlStorage, or a stand-in in tests. */
export interface UsageSql {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] }
}

/** The limits in force for one request, from the server's settings. */
export interface AgentLimits {
  /** Requests to `/mcp` a member's agents may send each minute; null for no limit. */
  ratePerMinute: number | null
  /** `tools/call` requests a member's agents may send each week; null for no limit. */
  weeklyCalls: number | null
  /** The week's limit is one pool for every member of the server, not one for each. */
  weeklyShared: boolean
}

/** The week's limit and whose calls it counts. */
export type WeeklyLimit = Pick<AgentLimits, 'weeklyCalls' | 'weeklyShared'>

export interface AgentUsage {
  /** The week counted: from Monday 00:00 UTC, until `resetsAt`. */
  weekStart: number
  resetsAt: number
  /** The member's `tools/call` requests so far this week. */
  calls: number
  /** Every member's together. */
  total: number
  limit: number | null
  /** Whether the limit counts `total` (one pool for the server) or the member's own `calls`. */
  shared: boolean
  remaining: number | null
}

/** Monday 00:00 UTC of the week `now` falls in. 1 January 1970 was a Thursday. */
export function weekStart(now: number): number {
  return now - ((now + 3 * DAY) % WEEK)
}

const Message = v.looseObject({ method: v.string() })

/**
 * How many tool calls a request body asks for: JSON-RPC `tools/call` messages, alone or in a
 * batch. Everything else (`initialize`, `tools/list`, pings, notifications) counts for nothing.
 */
export function toolCallCount(body: string): number {
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson()), body)
  if (!parsed.success) return 0
  const messages: unknown[] = Array.isArray(parsed.output) ? parsed.output : [parsed.output]
  return messages.filter((message) => {
    const call = v.safeParse(Message, message)
    return call.success && call.output.method === 'tools/call'
  }).length
}

export function usageOf(calls: number, total: number, weekly: WeeklyLimit, now: number): AgentUsage {
  const start = weekStart(now)
  const limit = weekly.weeklyCalls
  const counted = weekly.weeklyShared ? total : calls
  return {
    weekStart: start,
    resetsAt: start + WEEK,
    calls,
    total,
    limit,
    shared: weekly.weeklyShared,
    remaining: limit === null ? null : Math.max(0, limit - counted)
  }
}

export function callsThisWeek(sql: UsageSql, userId: string, now: number): number {
  const row = sql.exec('SELECT calls FROM agent_usage WHERE user_id = ? AND week = ?', userId, weekStart(now)).toArray()[0]
  return Number(row?.calls ?? 0)
}

/** Every member's tool calls this week, together. */
export function totalThisWeek(sql: UsageSql, now: number): number {
  const row = sql.exec('SELECT COALESCE(SUM(calls), 0) AS calls FROM agent_usage WHERE week = ?', weekStart(now)).toArray()[0]
  return Number(row?.calls ?? 0)
}

export function memberUsage(sql: UsageSql, userId: string, weekly: WeeklyLimit, now: number): AgentUsage {
  return usageOf(callsThisWeek(sql, userId, now), totalThisWeek(sql, now), weekly, now)
}

/**
 * Counts `calls` tool calls for a member, unless they would pass the weekly limit (the member's
 * own, or the server's pool): then nothing is counted and the request is to be refused.
 */
export function countCalls(
  sql: UsageSql,
  userId: string,
  calls: number,
  weekly: WeeklyLimit,
  now: number
): { allowed: boolean; usage: AgentUsage } {
  const before = callsThisWeek(sql, userId, now)
  const total = totalThisWeek(sql, now)
  if (calls <= 0) return { allowed: true, usage: usageOf(before, total, weekly, now) }
  const counted = weekly.weeklyShared ? total : before
  if (weekly.weeklyCalls !== null && counted + calls > weekly.weeklyCalls) {
    return { allowed: false, usage: usageOf(before, total, weekly, now) }
  }
  const week = weekStart(now)
  sql.exec(
    'INSERT INTO agent_usage (user_id, week, calls) VALUES (?, ?, ?) ON CONFLICT (user_id, week) DO UPDATE SET calls = calls + excluded.calls',
    userId,
    week,
    calls
  )
  if (before === 0) sql.exec('DELETE FROM agent_usage WHERE week < ?', week - KEPT_WEEKS * WEEK)
  return { allowed: true, usage: usageOf(before + calls, total + calls, weekly, now) }
}

/** Gives back calls that never reached the app. */
export function refundCalls(sql: UsageSql, userId: string, calls: number, now: number): void {
  sql.exec('UPDATE agent_usage SET calls = MAX(0, calls - ?) WHERE user_id = ? AND week = ?', calls, userId, weekStart(now))
}

/** Every member whose agents called a tool this week, the busiest first. */
export function listUsage(sql: UsageSql, now: number): { userId: string; calls: number }[] {
  return sql
    .exec('SELECT user_id, calls FROM agent_usage WHERE week = ? AND calls > 0 ORDER BY calls DESC', weekStart(now))
    .toArray()
    .map((row) => ({ userId: String(row.user_id), calls: Number(row.calls) }))
}

/** A member's counts, when the member is deleted. */
export function dropUsage(sql: UsageSql, userId: string): void {
  sql.exec('DELETE FROM agent_usage WHERE user_id = ?', userId)
}

/** What an agent is told once the week's calls are used up. */
export function weeklyLimitMessage(usage: AgentUsage): string {
  const resets = new Date(usage.resetsAt).toISOString().slice(0, 10)
  const whose = usage.shared ? ', shared by the whole team' : ''
  return `Weekly remote MCP limit reached: ${usage.limit} tool calls a week${whose}. It resets on ${resets} (00:00 UTC). Upgrade the plan for unlimited remote MCP, or connect your agent to Kalka's local MCP server on your computer, which has no limit.`
}

export const RATE_LIMIT_MESSAGE = 'Too many requests to this MCP server in a minute. Wait a moment, then try again.'
