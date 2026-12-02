import type { Directory } from './directory'
import type { DocumentRoom } from './room'
import type { AgentEditor } from './agents/editor'
import type { AgentRelay } from './agents/relay'
import type { AgentLimits } from './agents/usage'
import { DEFAULT_MAX_AUTO_VERSIONS, type VersionPolicy } from './versions'

export interface Env {
  DIRECTORY: DurableObjectNamespace<Directory>
  ROOMS: DurableObjectNamespace<DocumentRoom>
  /** Each member's relay to their Kalka app, for agents that connect through the server. */
  AGENTS: DurableObjectNamespace<AgentRelay>
  /**
   * Each document as remote agents edit it while its members' apps are closed. Absent on a
   * deployment made before hosted agents: agents then reach the member's app only.
   */
  AGENT_EDITORS?: DurableObjectNamespace<AgentEditor>
  /** Cloudflare Browser Rendering, for agents' screenshots of documents nobody has open. */
  BROWSER?: Fetcher
  /** Typed once to create the first administrator. */
  KALKA_SETUP_CODE?: string
  KALKA_SERVER_NAME?: string
  /** The server's own address, when a proxy hides it from requests. */
  KALKA_PUBLIC_URL?: string
  /** Web origins of Kalka editors allowed to receive sign-in codes, comma-separated. */
  KALKA_APP_ORIGINS?: string
  /**
   * Set per request by a host that runs many tenants on one deployment, to give each its own
   * directory and rooms. Leave unset on a self-hosted server.
   */
  KALKA_TENANT?: string
  /** "false" turns off email and password sign-in, once single sign-on works. */
  KALKA_LOCAL_LOGIN?: string
  /** Docker: how many reverse proxies stand in front, whose X-Forwarded-For entries are trusted. */
  KALKA_TRUSTED_PROXIES?: string
  /** "true" lets single sign-on link to existing password accounts by verified email. */
  KALKA_OIDC_LINK_LOCAL_ACCOUNTS?: string
  /** Any other KALKA_* setting, read by the enterprise module. */
  [key: string]: unknown
}

export type Role = 'admin' | 'editor' | 'viewer'
export const ROLES: readonly Role[] = ['admin', 'editor', 'viewer']

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}

export interface User {
  id: string
  email: string
  name: string
  role: Role
  source: 'local' | 'sso'
  disabled: boolean
  createdAt: number
  lastSeenAt: number | null
  /** Created or updated by an identity provider (user provisioning). */
  provisioned: boolean
}

/** What the members who open a document by its link may do with it: change it, or only look. */
export type LinkRole = 'edit' | 'view'
export const LINK_ROLES: readonly LinkRole[] = ['edit', 'view']

export interface DocumentInfo {
  id: string
  name: string
  createdBy: string
  createdAt: number
  updatedAt: number
  /** Whether a Kalka file of the document has been saved on the server. */
  hasFile: boolean
  /** Kalka windows that have it open now. */
  live: number
  /** Size and save time of the Kalka file, when the server knows them. */
  fileSize: number | null
  fileSavedAt: number | null
  /** A file uploaded outside Kalka (WebDAV, a restore), waiting for a Kalka client to apply it. */
  pending: { at: number; by: string } | null
  /** Whether members open it to edit, or only to look; its maker and administrators always edit. */
  linkRole: LinkRole
  /** For a branch: the file it branches from, which merging it replaces. */
  branchOf: string | null
  /** For a branch: when the file it branches from was last saved as it branched. */
  branchBase: number | null
}

/**
 * The role someone has in one document: their account's, lowered to viewer when the document
 * is shared to view, except for administrators and whoever made it, who keep editing it and
 * choose how it is shared.
 */
export function documentRole(
  user: Pick<User, 'id' | 'role'>,
  document: Pick<DocumentInfo, 'createdBy' | 'linkRole'>
): Role {
  if (user.role === 'viewer' || user.role === 'admin') return user.role
  if (document.linkRole === 'view' && document.createdBy !== user.id) return 'viewer'
  return user.role
}

/** Whether someone may choose how a document is shared: an administrator, or its maker if an editor. */
export function canChooseLinkRole(
  user: Pick<User, 'id' | 'role'>,
  document: Pick<DocumentInfo, 'createdBy'>
): boolean {
  return user.role === 'admin' || (user.role === 'editor' && document.createdBy === user.id)
}

/** A document in the trash: when it was moved there, by whom, and when it goes for good. */
export interface TrashedDocument {
  id: string
  name: string
  deletedAt: number
  deletedBy: string | null
  expiresAt: number
}

export const SERVER_VERSION = '0.1.0'

export function setting(env: Env, name: string): string | undefined {
  const value = env[name]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

export function listSetting(env: Env, name: string): string[] {
  return (setting(env, name) ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '')
}

/** Settings an administrator may change from the console; the environment wins over them. */
export const CONSOLE_SETTINGS = [
  'KALKA_SERVER_NAME', 'KALKA_LOCAL_LOGIN', 'KALKA_APP_ORIGINS', 'KALKA_LICENSE_KEY', 'KALKA_VERSION_RETENTION_DAYS',
  'KALKA_VERSION_MAX_AUTO', 'KALKA_MCP_RATE_PER_MINUTE', 'KALKA_MCP_WEEKLY_CALLS', 'KALKA_MCP_WEEKLY_SCOPE',
  'KALKA_SMTP_HOST', 'KALKA_SMTP_PORT', 'KALKA_SMTP_SECURE', 'KALKA_SMTP_USER', 'KALKA_SMTP_PASSWORD', 'KALKA_SMTP_FROM',
  'KALKA_OIDC_ISSUER', 'KALKA_OIDC_CLIENT_ID', 'KALKA_OIDC_CLIENT_SECRET', 'KALKA_OIDC_LABEL', 'KALKA_OIDC_SCOPES',
  'KALKA_OIDC_GROUPS_CLAIM', 'KALKA_OIDC_ADMIN_GROUPS', 'KALKA_OIDC_EDITOR_GROUPS', 'KALKA_OIDC_VIEWER_GROUPS',
  'KALKA_OIDC_ALLOWED_GROUPS', 'KALKA_OIDC_DEFAULT_ROLE', 'KALKA_OIDC_TRUST_EMAIL', 'KALKA_OIDC_TOKEN_AUTH'
] as const

/**
 * How many days the versions a file keeps by itself stay, or null to keep them whatever their
 * age. Named versions, and those kept before a restore, stay until the file goes.
 */
export function versionRetentionDays(env: Env): number | null {
  const days = Number(setting(env, 'KALKA_VERSION_RETENTION_DAYS'))
  return Number.isInteger(days) && days >= 1 && days <= 36500 ? days : null
}

/**
 * Which automatic versions a file keeps. `KALKA_VERSION_MAX_AUTO` is how many: the latest 50 by
 * default, or `unlimited` for all of them, thinned as they age (see versions.ts). A host that
 * runs many tenants sets both per request, so each tenant has its own history.
 */
export function versionPolicy(env: Env): VersionPolicy {
  const raw = setting(env, 'KALKA_VERSION_MAX_AUTO')
  const max = Number(raw)
  return {
    retentionDays: versionRetentionDays(env),
    maxAuto: raw === 'unlimited' ? null : Number.isInteger(max) && max >= 1 && max <= 100_000 ? max : DEFAULT_MAX_AUTO_VERSIONS
  }
}

/**
 * `KALKA_READ_ONLY=true`, from the environment only: everyone acts as a viewer for the request,
 * so files open, export and take comments, and nothing else changes. For a host that runs many
 * tenants and sets it per request, on a tenant or on one of its documents.
 */
export function readOnly(env: Env): boolean {
  return setting(env, 'KALKA_READ_ONLY') === 'true'
}

export const DEFAULT_MCP_RATE_PER_MINUTE = 300

/**
 * What a member's remote agents may ask of `/mcp`. Each minute: `KALKA_MCP_RATE_PER_MINUTE`
 * requests, 300 by default, `0` for no limit. Each week: `KALKA_MCP_WEEKLY_CALLS` tool calls,
 * none by default, so a self-hosted server never counts anyone out; a host that runs many
 * tenants sets it per request for the tenants it wants to limit. `KALKA_MCP_WEEKLY_SCOPE=server`
 * makes the week's limit one pool for all members instead of one for each.
 */
export function agentLimits(env: Env): AgentLimits {
  const rawRate = setting(env, 'KALKA_MCP_RATE_PER_MINUTE')
  const rate = Number(rawRate)
  const weekly = Number(setting(env, 'KALKA_MCP_WEEKLY_CALLS'))
  return {
    ratePerMinute:
      rawRate === undefined || !Number.isInteger(rate) || rate < 0 || rate > 100_000 ? DEFAULT_MCP_RATE_PER_MINUTE : rate === 0 ? null : rate,
    weeklyCalls: Number.isInteger(weekly) && weekly >= 1 && weekly <= 100_000_000 ? weekly : null,
    weeklyShared: setting(env, 'KALKA_MCP_WEEKLY_SCOPE') === 'server'
  }
}

/** Never sent back to the console, only whether they are set. */
export const SECRET_SETTINGS = new Set(['KALKA_SMTP_PASSWORD', 'KALKA_OIDC_CLIENT_SECRET', 'KALKA_LICENSE_KEY'])

/** The settings in force: each from the environment when it sets one, else from the console. */
export function withStoredSettings(env: Env, stored: Record<string, string>): Env {
  const merged: Env = Object.assign(Object.create(null) as Env, env)
  // Only allowed settings are ever stored: the core's and those the enterprise module declares.
  for (const [key, value] of Object.entries(stored)) {
    if (key.startsWith('KALKA_') && key !== 'KALKA_TENANT' && setting(env, key) === undefined) merged[key] = value
  }
  merged.DIRECTORY = env.DIRECTORY
  merged.ROOMS = env.ROOMS
  return merged
}
