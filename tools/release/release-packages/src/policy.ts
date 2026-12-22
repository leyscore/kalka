/** Where releases go, whatever npm is configured to do on the machine that publishes them. */
export const RELEASE_POLICY = {
  access: 'public',
  provenance: true,
  registry: 'https://registry.npmjs.org/'
} as const
