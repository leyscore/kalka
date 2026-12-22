import { parseDevMCPConfiguration, type DevMCPConfiguration } from './dev-control'

const LARGEST_REQUEST = 70_000

/** Why the development server turns a request down, with the HTTP status that says so. */
export class RefusedRequestError extends Error {
  override readonly name = 'RefusedRequestError'

  constructor(
    readonly status: 400 | 401 | 413,
    reason: string,
    options?: ErrorOptions
  ) {
    super(reason, options)
  }
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (cause) {
    throw new RefusedRequestError(400, 'Malformed JSON configuration', { cause })
  }
}

/** The configuration in a request's body, read no further than a configuration can be long. */
export async function readConfiguration(
  body: AsyncIterable<Uint8Array | string>
): Promise<DevMCPConfiguration> {
  let bytes = Buffer.alloc(0)
  for await (const chunk of body) {
    bytes = Buffer.concat([bytes, Buffer.from(chunk as Uint8Array)])
    if (bytes.length > LARGEST_REQUEST)
      throw new RefusedRequestError(413, 'Request body is too large')
  }
  const configuration = parseDevMCPConfiguration(parsed(bytes.toString('utf8')))
  if (configuration) return configuration
  throw new RefusedRequestError(400, 'Invalid MCP configuration')
}
