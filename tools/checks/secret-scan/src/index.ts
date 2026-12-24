import { scanForSecrets } from './scan.ts'

const exitCode = scanForSecrets((argv) => {
  if (!Bun.which(argv[0] ?? '')) return undefined
  const { exitCode, success } = Bun.spawnSync(argv, { stdout: 'inherit', stderr: 'inherit' })
  // A scanner that a signal stopped has no exit code of its own.
  return success ? 0 : exitCode || 1
})

if (exitCode !== 0) {
  console.error('Secret scan failed.')
  process.exit(exitCode)
}
console.log('Secret scan passed.')
