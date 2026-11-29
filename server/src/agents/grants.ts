import { hashToken, randomId, randomToken } from '../crypto'

/**
 * Agents that reach a member's Kalka app through this server: the clients they registered
 * (OAuth dynamic client registration), and the access each member granted one of them. The
 * tables live in the directory; these helpers run inside it.
 */
export const AGENT_SCHEMA = `
CREATE TABLE IF NOT EXISTS agent_clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  redirect_uris TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_grants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  client_name TEXT NOT NULL,
  refresh_hash TEXT NOT NULL UNIQUE,
  refresh_expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  last_used INTEGER
);
CREATE TABLE IF NOT EXISTS agent_tokens (
  hash TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
`

export const ACCESS_TOKEN_SECONDS = 60 * 60
const ACCESS_TOKEN_MS = ACCESS_TOKEN_SECONDS * 1000
const REFRESH_TOKEN_MS = 30 * 24 * 60 * 60 * 1000
const MAX_CLIENTS = 500
const MAX_GRANTS_PER_USER = 20
const SEEN_EVERY_MS = 60 * 1000

export interface AgentClient {
  id: string
  name: string
  redirectUris: string[]
}

export interface AgentGrant {
  id: string
  clientName: string
  createdAt: number
  lastUsedAt: number | null
}

export interface AgentTokens {
  accessToken: string
  refreshToken: string
  expiresIn: number
}

function first<T>(sql: SqlStorage, query: string, ...bindings: unknown[]): T | undefined {
  return sql.exec(query, ...bindings).toArray()[0] as T | undefined
}

function parseUris(text: string): string[] {
  try {
    const value: unknown = JSON.parse(text)
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

/** Registers a client; the oldest go first once the server keeps too many. */
export function registerClient(sql: SqlStorage, name: string, redirectUris: string[]): AgentClient {
  const id = randomId(24)
  sql.exec(
    'INSERT INTO agent_clients (id, name, redirect_uris, created_at) VALUES (?, ?, ?, ?)',
    id,
    name,
    JSON.stringify(redirectUris),
    Date.now()
  )
  sql.exec(
    'DELETE FROM agent_clients WHERE id NOT IN (SELECT id FROM agent_clients ORDER BY created_at DESC LIMIT ?) AND id NOT IN (SELECT client_id FROM agent_grants)',
    MAX_CLIENTS
  )
  return { id, name, redirectUris }
}

export function clientById(sql: SqlStorage, id: string): AgentClient | null {
  const row = first<{ id: string; name: string; redirect_uris: string }>(
    sql,
    'SELECT id, name, redirect_uris FROM agent_clients WHERE id = ?',
    id
  )
  return row ? { id: row.id, name: row.name, redirectUris: parseUris(row.redirect_uris) } : null
}

async function issue(sql: SqlStorage, grantId: string): Promise<AgentTokens> {
  const accessToken = randomToken()
  const refreshToken = randomToken()
  const now = Date.now()
  sql.exec('DELETE FROM agent_tokens WHERE expires_at < ?', now)
  sql.exec(
    'INSERT INTO agent_tokens (hash, grant_id, expires_at) VALUES (?, ?, ?)',
    await hashToken(accessToken),
    grantId,
    now + ACCESS_TOKEN_MS
  )
  sql.exec(
    'UPDATE agent_grants SET refresh_hash = ?, refresh_expires_at = ? WHERE id = ?',
    await hashToken(refreshToken),
    now + REFRESH_TOKEN_MS,
    grantId
  )
  return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_SECONDS }
}

/** A new grant for a member and a client, with its first tokens. */
export async function createGrant(sql: SqlStorage, userId: string, client: AgentClient): Promise<AgentTokens> {
  const id = randomId(16)
  const now = Date.now()
  sql.exec(
    'INSERT INTO agent_grants (id, user_id, client_id, client_name, refresh_hash, refresh_expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id,
    userId,
    client.id,
    client.name,
    await hashToken(randomToken()),
    now,
    now
  )
  // A member keeps a bounded number of agents: the least recently used go first.
  const extra = sql
    .exec(
      'SELECT id FROM agent_grants WHERE user_id = ? ORDER BY COALESCE(last_used, created_at) DESC LIMIT -1 OFFSET ?',
      userId,
      MAX_GRANTS_PER_USER
    )
    .toArray() as { id: string }[]
  for (const row of extra) revokeGrant(sql, userId, row.id)
  return issue(sql, id)
}

/** Trades a refresh token for new tokens; the old refresh token stops working. */
export async function refreshGrant(sql: SqlStorage, clientId: string, refreshToken: string): Promise<AgentTokens | null> {
  const row = first<{ id: string; client_id: string; refresh_expires_at: number }>(
    sql,
    'SELECT id, client_id, refresh_expires_at FROM agent_grants WHERE refresh_hash = ?',
    await hashToken(refreshToken)
  )
  if (!row || row.client_id !== clientId || row.refresh_expires_at < Date.now()) return null
  sql.exec('DELETE FROM agent_tokens WHERE grant_id = ?', row.id)
  return issue(sql, row.id)
}

/** The member an access token acts for, or null when it is unknown or expired. */
/** Who an access token speaks for: the member, and the agent they allowed. */
export interface GrantHolder {
  userId: string
  grantId: string
  clientName: string
}

export async function grantUser(sql: SqlStorage, accessToken: string): Promise<GrantHolder | null> {
  const row = first<{ grant_id: string; expires_at: number; user_id: string; client_name: string; last_used: number | null }>(
    sql,
    'SELECT agent_tokens.grant_id, agent_tokens.expires_at, agent_grants.user_id, agent_grants.client_name, agent_grants.last_used FROM agent_tokens JOIN agent_grants ON agent_grants.id = agent_tokens.grant_id WHERE agent_tokens.hash = ?',
    await hashToken(accessToken)
  )
  const now = Date.now()
  if (!row || row.expires_at < now) return null
  if (!row.last_used || now - row.last_used > SEEN_EVERY_MS) {
    sql.exec('UPDATE agent_grants SET last_used = ? WHERE id = ?', now, row.grant_id)
  }
  return { userId: row.user_id, grantId: row.grant_id, clientName: row.client_name }
}

export function listGrants(sql: SqlStorage, userId: string): AgentGrant[] {
  return (
    sql
      .exec(
        'SELECT id, client_name, created_at, last_used FROM agent_grants WHERE user_id = ? ORDER BY created_at DESC',
        userId
      )
      .toArray() as { id: string; client_name: string; created_at: number; last_used: number | null }[]
  ).map((row) => ({ id: row.id, clientName: row.client_name, createdAt: row.created_at, lastUsedAt: row.last_used }))
}

export function revokeGrant(sql: SqlStorage, userId: string, id: string): boolean {
  const removed = sql.exec('DELETE FROM agent_grants WHERE id = ? AND user_id = ?', id, userId).rowsWritten > 0
  if (removed) sql.exec('DELETE FROM agent_tokens WHERE grant_id = ?', id)
  return removed
}

/** Everything a member granted, when the member is deleted. */
export function revokeAllGrants(sql: SqlStorage, userId: string): void {
  sql.exec('DELETE FROM agent_tokens WHERE grant_id IN (SELECT id FROM agent_grants WHERE user_id = ?)', userId)
  sql.exec('DELETE FROM agent_grants WHERE user_id = ?', userId)
}
