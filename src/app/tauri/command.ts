interface PlatformCommand {
  /** A scope in `electron/capabilities/shell.json`, which fixes the whole command line. */
  command: string
  args: string[]
}

/** The browser's name for itself; none where there is no browser, or only part of one. */
function userAgentHere(): string {
  const browser: Partial<Navigator> = 'navigator' in globalThis ? navigator : {}
  return browser.userAgent ?? ''
}

/**
 * How to start a command-line tool on this computer. npm installs its tools on Windows as `.cmd`
 * files, which only a shell can start, so `cmd` starts them there. Each tool has a scope of its
 * own for that, `cmd-<tool>`: one for `cmd` itself would let the page run anything.
 */
export function resolvePlatformCommand(
  tool: string,
  args: string[] = [],
  userAgent = userAgentHere()
): PlatformCommand {
  if (!userAgent.includes('Windows')) return { command: tool, args }
  return { command: `cmd-${tool}`, args: ['/c', tool, ...args] }
}
