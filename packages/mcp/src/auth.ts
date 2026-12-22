import { createHash, timingSafeEqual } from 'node:crypto'

const SCHEME = 'Bearer '

export function bearerToken(authorization: string | undefined | null): string | null {
  return authorization?.startsWith(SCHEME) ? authorization.slice(SCHEME.length) : null
}

/** The token of an MCP request; clients that cannot set `Authorization` send `x-mcp-token`. */
export function mcpRequestToken(
  authorization: string | undefined | null,
  tokenHeader: string | undefined | null
): string | null {
  return bearerToken(authorization) ?? tokenHeader ?? null
}

const digest = (token: string) => createHash('sha256').update(token).digest()

/** Whether a client may go on. Tokens are compared as digests, so timing tells nothing of them. */
export function isAuthorized(provided: string | null, expected: string | null): boolean {
  if (expected === null) return true
  return provided !== null && timingSafeEqual(digest(provided), digest(expected))
}

/**
 * The token `KALKA_MCP_AUTH_TOKEN` asks for: `undefined` when it is not set, `null` when it is
 * empty, which turns authentication off. Blanks alone are more likely a mistake than either.
 */
export function authTokenFromEnv(
  raw = process.env.KALKA_MCP_AUTH_TOKEN
): string | null | undefined {
  if (!raw) return raw === undefined ? undefined : null
  const token = raw.trim()
  if (token) return token
  throw new Error(
    'KALKA_MCP_AUTH_TOKEN is whitespace-only. Set a real token, or use an empty string to disable auth.'
  )
}
