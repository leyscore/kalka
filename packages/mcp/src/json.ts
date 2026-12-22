export type RPCJSONObject = { [key: string]: unknown }

/** Sends one command to the app and gives back what it answered. */
export type RPCSender = (body: RPCJSONObject) => Promise<unknown>

export function isJSONObject(value: unknown): value is RPCJSONObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export const errorMessage = (thrown: unknown): string =>
  thrown instanceof Error ? thrown.message : String(thrown)

/** The `code` of a Node.js system error, such as `ENOENT`. */
export function errorCode(thrown: unknown): string | undefined {
  if (typeof thrown !== 'object' || thrown === null || !('code' in thrown)) return undefined
  return typeof thrown.code === 'string' ? thrown.code : undefined
}
