/**
 * What `.github/workflows/mcp.yml` publishes for each release beside the installers: the stdio
 * bridge as the `@kalka-design/mcp` npm package, and the MCP Registry entry that lists that package, the
 * `.mcpb` bundle attached to the release, and Kalka Cloud's remote endpoint.
 */

/** Registry name; GitHub sign-in owns the `io.github.leyscore/` namespace. */
export const MCP_REGISTRY_NAME = 'io.github.leyscore/kalka'
export const MCP_NPM_PACKAGE = '@kalka-design/mcp'
/** The command the package installs. */
export const MCP_COMMAND = 'kalka-mcp'
export const MCP_NPM_ENTRY = 'dist/stdio.mjs'

const REPOSITORY = 'https://github.com/leyscore/kalka'
const DOCS = 'https://kalka.design/docs/mcp'

/** The npm manifest; `mcpName` is how the registry checks that the package belongs to the entry. */
export function mcpNpmManifest(version: string) {
  return {
    name: MCP_NPM_PACKAGE,
    version,
    description: 'MCP server for Kalka, the design app where every layer is real HTML and CSS.',
    mcpName: MCP_REGISTRY_NAME,
    license: 'MIT',
    homepage: DOCS,
    repository: {
      type: 'git',
      url: `git+${REPOSITORY}.git`,
      directory: 'packages/mcp'
    },
    bugs: `${REPOSITORY}/issues`,
    keywords: ['mcp', 'model-context-protocol', 'design', 'html', 'css', 'kalka'],
    type: 'module',
    bin: { [MCP_COMMAND]: `./${MCP_NPM_ENTRY}` },
    files: ['dist'],
    engines: { node: '>=20' }
  }
}

export interface MCPRegistryOptions {
  version: string
  /** SHA-256 of the `.mcpb` attached to the `v<version>` release, in hex. */
  bundleSha256: string
}

/** The registry's `server.json`; its description is limited to 100 characters. */
export function mcpRegistryServer({ version, bundleSha256 }: MCPRegistryOptions) {
  return {
    $schema: 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
    name: MCP_REGISTRY_NAME,
    title: 'Kalka',
    description:
      'Lets AI agents edit designs in Kalka, the design app where every layer is real HTML and CSS.',
    version,
    websiteUrl: DOCS,
    repository: {
      url: REPOSITORY,
      source: 'github',
      subfolder: 'packages/mcp'
    },
    packages: [
      {
        registryType: 'mcpb',
        identifier: `${REPOSITORY}/releases/download/v${version}/kalka.mcpb`,
        fileSha256: bundleSha256,
        transport: { type: 'stdio' }
      },
      {
        registryType: 'npm',
        identifier: MCP_NPM_PACKAGE,
        version,
        transport: { type: 'stdio' }
      }
    ],
    remotes: [
      {
        type: 'streamable-http',
        url: 'https://app.kalka.design/w/{workspace}/mcp',
        variables: {
          workspace: {
            description:
              'Your Kalka Cloud workspace ID. The desktop app shows the full address under Remote agents.',
            isRequired: true
          }
        }
      }
    ]
  }
}
