// The rules behind the server's limits, checked without a server: which automatic versions a
// file keeps, how a week of tool calls is counted, and what an agent is told at the limit.
// The modules are TypeScript with no imports of their own, which Node runs as they are.
//   node test/limits.mjs
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'

import { countCalls, callsThisWeek, dropUsage, listUsage, memberUsage, refundCalls, toolCallCount, usageOf, USAGE_SCHEMA, weekStart, weeklyLimitMessage } from '../src/agents/usage.ts'
import { DEFAULT_VERSION_POLICY, staleAutoVersions } from '../src/versions.ts'

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE
const WEEK = 7 * DAY

// ---------- Version history ----------

const NOW = Date.UTC(2026, 10, 30, 12) // Monday 30 November 2026, noon
/** One automatic version every half hour of an eight-hour day, for `days` days back from now. */
function history(days) {
  const versions = []
  for (let day = 0; day < days; day++) {
    for (let slot = 0; slot < 16; slot++) {
      const createdAt = Date.UTC(2026, 10, 30 - day, 9) + slot * 30 * MINUTE
      if (createdAt <= NOW) versions.push({ id: `d${day}s${slot}`, createdAt })
    }
  }
  return versions
}
const kept = (versions, policy) => {
  const stale = new Set(staleAutoVersions(versions, policy, NOW))
  return versions.filter((version) => !stale.has(version.id))
}

// A self-hosted server's default is unchanged: the latest 50, whatever their age.
const year = history(365)
const byDefault = kept(year, DEFAULT_VERSION_POLICY)
assert.equal(byDefault.length, 50)
assert.deepEqual(byDefault.map((version) => version.id).sort(), [...year].sort((a, b) => b.createdAt - a.createdAt).slice(0, 50).map((version) => version.id).sort())
// Days of retention, with the default cap: both apply.
assert.equal(kept(history(3), { retentionDays: 1, maxAuto: 50 }).every((version) => NOW - version.createdAt <= DAY), true)
assert.equal(kept(year, { retentionDays: 30, maxAuto: 50 }).length, 50)

// Unlimited history never loses a day that was worked on: every version of the last two days,
// then the last of each day, then past ninety days the last of each week.
const unlimited = kept(year, { retentionDays: null, maxAuto: null })
const recent = year.filter((version) => NOW - version.createdAt <= 2 * DAY)
assert.ok(recent.length > 16 && recent.every((version) => unlimited.includes(version)), 'the last two days are whole')
const dailyZone = unlimited.filter((version) => NOW - version.createdAt > 2 * DAY && NOW - version.createdAt <= 90 * DAY)
assert.equal(new Set(dailyZone.map((version) => Math.floor(version.createdAt / DAY))).size, dailyZone.length, 'one a day after two days')
// The day the two-day window cuts through keeps its last version outside the window too.
const cutDay = Math.floor((NOW - 2 * DAY) / DAY)
assert.ok(dailyZone.every((version) => version.id.endsWith('s15') || Math.floor(version.createdAt / DAY) === cutDay), 'the last of each day')
assert.equal(dailyZone.length, 89, "days 2 to 90 back, one each")
const weeklyZone = unlimited.filter((version) => NOW - version.createdAt > 90 * DAY)
assert.ok(weeklyZone.length >= 39 && weeklyZone.length <= 41, `one a week after ninety days: ${weeklyZone.length}`)
const newestWeekly = Math.max(...weeklyZone.map((version) => version.createdAt))
assert.ok(weeklyZone.every((version) => new Date(version.createdAt).getUTCDay() === 0 || version.createdAt === newestWeekly), 'the last of each week is its Sunday')
assert.ok(unlimited.length < 180, `a year of full days stays small: ${unlimited.length}`)
assert.ok(NOW - Math.min(...unlimited.map((version) => version.createdAt)) > 357 * DAY, 'history reaches back to the first week of the year')
// Thinning again changes nothing: what survived once survives every later pass that day.
assert.deepEqual(staleAutoVersions(unlimited, { retentionDays: null, maxAuto: null }, NOW), [])

// Thirty days without a cap: the month is really there, a version a day, and nothing older.
const month = kept(year, { retentionDays: 30, maxAuto: null })
assert.ok(month.every((version) => NOW - version.createdAt <= 30 * DAY))
assert.equal(new Set(month.map((version) => Math.floor(version.createdAt / DAY))).size, 31, 'every day of the month has a version')
assert.ok(month.length < 70, `a month of full days: ${month.length}`)
assert.deepEqual(staleAutoVersions([], { retentionDays: 30, maxAuto: null }, NOW), [])

// ---------- A week of tool calls ----------

assert.equal(weekStart(NOW), Date.UTC(2026, 10, 30), 'a week starts on Monday, 00:00 UTC')
assert.equal(weekStart(Date.UTC(2026, 11, 6, 23, 59)), Date.UTC(2026, 10, 30), 'Sunday night is the same week')
assert.equal(weekStart(Date.UTC(2026, 11, 7)), Date.UTC(2026, 11, 7))
assert.equal(weekStart(0), Date.UTC(1969, 11, 29))

const rpc = (method, id = 1) => ({ jsonrpc: '2.0', id, method })
assert.equal(toolCallCount(JSON.stringify(rpc('tools/call'))), 1)
for (const method of ['initialize', 'tools/list', 'ping', 'notifications/initialized', 'resources/read']) {
  assert.equal(toolCallCount(JSON.stringify(rpc(method))), 0, `${method} is not a tool call`)
}
assert.equal(toolCallCount(JSON.stringify([rpc('tools/call', 1), rpc('tools/list', 2), rpc('tools/call', 3)])), 2, 'each call of a batch counts')
assert.equal(toolCallCount('not json'), 0)
assert.equal(toolCallCount(''), 0)
assert.equal(toolCallCount(JSON.stringify({ params: { name: 'tools/call' } })), 0)

/** The directory's SqlStorage, as far as the counters use it. */
const database = new DatabaseSync(':memory:')
database.exec(USAGE_SCHEMA)
const sql = { exec: (query, ...bindings) => {
  const statement = database.prepare(query)
  const rows = /^\s*SELECT/i.test(query) ? statement.all(...bindings) : (statement.run(...bindings), [])
  return { toArray: () => rows }
} }

const NONE = { weeklyCalls: null, weeklyShared: false }
const EACH = { weeklyCalls: 5, weeklyShared: false }
const POOL = { weeklyCalls: 5, weeklyShared: true }

// Without a limit, calls are counted and never refused.
assert.deepEqual(countCalls(sql, 'ada', 3, NONE, NOW), { allowed: true, usage: { weekStart: Date.UTC(2026, 10, 30), resetsAt: Date.UTC(2026, 11, 7), calls: 3, total: 3, limit: null, shared: false, remaining: null } })
assert.equal(countCalls(sql, 'ada', 1000, NONE, NOW).usage.calls, 1003)
// With one for each member, the call that would pass it is refused and not counted; others keep their own count.
for (let call = 1; call <= 5; call++) assert.equal(countCalls(sql, 'bo', 1, EACH, NOW).usage.remaining, 5 - call)
const over = countCalls(sql, 'bo', 1, EACH, NOW)
assert.equal(over.allowed, false)
assert.deepEqual([over.usage.calls, over.usage.limit, over.usage.remaining], [5, 5, 0])
assert.equal(callsThisWeek(sql, 'bo', NOW), 5, 'a refused call is not counted')
assert.equal(countCalls(sql, 'cy', 4, EACH, NOW).allowed, true)
assert.equal(countCalls(sql, 'cy', 2, EACH, NOW).allowed, false, 'a batch that would pass the limit is refused whole')
assert.equal(countCalls(sql, 'cy', 1, EACH, NOW).usage.remaining, 0)
// What is not a tool call is let through at the limit, and counts for nothing.
assert.deepEqual([countCalls(sql, 'bo', 0, EACH, NOW).allowed, callsThisWeek(sql, 'bo', NOW)], [true, 5])
// Calls that never reached Kalka are given back.
refundCalls(sql, 'bo', 2, NOW)
assert.equal(callsThisWeek(sql, 'bo', NOW), 3)
refundCalls(sql, 'bo', 10, NOW)
assert.equal(callsThisWeek(sql, 'bo', NOW), 0)
// The next Monday starts from nothing; the week before is still there to read.
countCalls(sql, 'bo', 5, EACH, NOW)
assert.equal(countCalls(sql, 'bo', 1, EACH, NOW + 6 * DAY).allowed, false)
assert.equal(countCalls(sql, 'bo', 1, EACH, NOW + WEEK).allowed, true)
assert.equal(callsThisWeek(sql, 'bo', NOW), 5)
assert.deepEqual(listUsage(sql, NOW), [{ userId: 'ada', calls: 1003 }, { userId: 'bo', calls: 5 }, { userId: 'cy', calls: 5 }])

// One pool for the whole server: every member's calls count toward the same limit, and each
// member's own number stays readable.
const WEEK2 = NOW + 2 * WEEK
assert.equal(countCalls(sql, 'ada', 2, POOL, WEEK2).usage.remaining, 3)
assert.deepEqual(countCalls(sql, 'bo', 2, POOL, WEEK2).usage, { weekStart: weekStart(WEEK2), resetsAt: weekStart(WEEK2) + WEEK, calls: 2, total: 4, limit: 5, shared: true, remaining: 1 })
assert.equal(countCalls(sql, 'cy', 2, POOL, WEEK2).allowed, false, 'the pool is nearly used up, whoever asks')
assert.equal(countCalls(sql, 'cy', 1, POOL, WEEK2).allowed, true)
const pooled = countCalls(sql, 'ada', 1, POOL, WEEK2)
assert.deepEqual([pooled.allowed, pooled.usage.calls, pooled.usage.total, pooled.usage.remaining], [false, 2, 5, 0])
assert.deepEqual(memberUsage(sql, 'dee', POOL, WEEK2), { ...pooled.usage, calls: 0 }, 'someone who called nothing sees the pool used up too')
assert.equal(memberUsage(sql, 'ada', EACH, WEEK2).remaining, 3, 'the same counts, read one member at a time')

// Old weeks go once a member starts a new one, and a deleted member's counts with them.
countCalls(sql, 'ada', 1, NONE, NOW + 20 * WEEK)
assert.equal(callsThisWeek(sql, 'cy', NOW), 0, 'weeks older than twelve are dropped')
dropUsage(sql, 'ada')
assert.deepEqual(listUsage(sql, NOW + 20 * WEEK), [])

// What the agent is told, and what a client reads to warn before the limit.
assert.equal(
  weeklyLimitMessage(usageOf(500, 500, { weeklyCalls: 500, weeklyShared: false }, NOW)),
  "Weekly remote MCP limit reached: 500 tool calls a week. It resets on 2026-12-07 (00:00 UTC). Upgrade the plan for unlimited remote MCP, or connect your agent to Kalka's local MCP server on your computer, which has no limit."
)
assert.match(weeklyLimitMessage(usageOf(20, 500, { weeklyCalls: 500, weeklyShared: true }, NOW)), /^Weekly remote MCP limit reached: 500 tool calls a week, shared by the whole team\. It resets on 2026-12-07 /)
const left = (calls) => usageOf(calls, calls, { weeklyCalls: 500, weeklyShared: false }, NOW).remaining
assert.deepEqual([left(400), left(475), left(600)], [100, 25, 0])

console.log('limits: all checks passed')
