import type { Connect, Plugin } from 'vite'

import { DEV_MCP_RESTART_PATH } from '../mcp/dev-control'
import { readConfiguration, RefusedRequestError } from '../mcp/dev-request'
import { DevMCPServer, type DevMCPServerOptions } from './dev/server'

/**
 * Takes a new configuration from the settings page and answers once the server runs with it. The
 * page proves it is the app's own with the token Vite gave it.
 */
export function configurationEndpoint(
  authToken: string | null,
  configure: DevMCPServer['configure']
): Connect.NextHandleFunction {
  const accept = async (request: Connect.IncomingMessage) => {
    const allowed = authToken && request.headers.authorization === `Bearer ${authToken}`
    if (!allowed) throw new RefusedRequestError(401, 'Unauthorized')
    await configure(await readConfiguration(request))
  }
  return (request, response, next) => {
    if (request.method !== 'POST') return next()
    const answer = (status: number, body?: string) => {
      response.statusCode = status
      response.end(body)
    }
    void accept(request).then(
      () => answer(204),
      (error: unknown) => {
        const status = error instanceof RefusedRequestError ? error.status : 500
        answer(status, error instanceof Error ? error.message : String(error))
      }
    )
  }
}

/** The running server, kept on the process because Vite evaluates its config again on a change. */
const RUNNING = Symbol.for('kalka.devMCP.server')
const running = globalThis as { [RUNNING]?: DevMCPServer }

/** Runs an MCP server next to Vite's own, for as long as Vite serves. */
export function automationPlugin(authToken: string | null, options: DevMCPServerOptions): Plugin {
  const server = new DevMCPServer(authToken, options)
  return {
    name: 'kalka-automation',
    async configureServer({ middlewares }) {
      const configure = server.configure.bind(server)
      middlewares.use(DEV_MCP_RESTART_PATH, configurationEndpoint(authToken, configure))
      // On a config change, Vite sets this server up before it closes the old one, whose child
      // still holds the port.
      await running[RUNNING]?.stop()
      running[RUNNING] = server
      await server.start()
    },
    buildEnd: () => server.stop()
  }
}
