/** Keeps the npm runs Pi starts quiet when they succeed: they write where this process does. */
const QUIET_NPM = {
  npm_config_loglevel: 'silent',
  npm_config_audit: 'false',
  npm_config_fund: 'false'
}

/**
 * Leaves stdout to the protocol: whatever else this process prints, such as a library's
 * `console.log`, goes to stderr from here on. Returns the only way left to write to stdout.
 */
export function reserveProtocolOutput(): typeof process.stdout.write {
  Object.assign(process.env, QUIET_NPM)
  const { stdout, stderr } = process
  const write = stdout.write.bind(stdout)
  stdout.write = stderr.write.bind(stderr)
  return write
}
