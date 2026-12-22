/** The version that `go` fetches where Gitleaks is not installed. */
const GITLEAKS = 'github.com/zricethezav/gitleaks/v8@v8.30.1'

const scan = ['dir', '--config', '.gitleaks.toml', '--redact', '--no-banner', '.']

/** The programs that can scan the repository, best first. */
export const SCANNERS = [
  ['gitleaks', ...scan],
  ['go', 'run', GITLEAKS, ...scan]
]

/**
 * Scans with the first program that is installed and returns its exit code. `run` returns
 * nothing for a missing program; without any, there was no scan and that is a failure too.
 */
export function scanForSecrets(run: (argv: string[]) => number | undefined): number {
  for (const scanner of SCANNERS) {
    const exitCode = run(scanner)
    if (exitCode !== undefined) return exitCode
  }
  return 1
}
