const LONGEST_ADDRESS = 2048
const THIS_COMPUTER = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * A server's address, or an error saying why Kalka will not call it. A token travels with every
 * request, so only this computer is reached without encryption.
 */
export function validateMCPConnectionURL(address: string): URL {
  if (address.length > LONGEST_ADDRESS || !URL.canParse(address)) {
    throw new Error('Enter a valid MCP server URL')
  }
  const url = new URL(address)
  if (url.username || url.password) throw new Error('MCP server URLs cannot contain credentials')
  const local = url.protocol === 'http:' && THIS_COMPUTER.has(url.hostname)
  if (!local && url.protocol !== 'https:') {
    throw new Error('MCP servers must use HTTPS, except on loopback addresses')
  }
  return url
}
