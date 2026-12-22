import { expect, test } from 'bun:test'

import { runAll } from '#package-quality/programs'

const script = (code: string) => [process.execPath, '--eval', code]

test('failures show what every program printed', async () => {
  const programs = [
    script("console.log('one out'); console.error('one err'); process.exit(1)"),
    script("console.log('fine')"),
    script("console.error('three err'); process.exit(3)")
  ]
  const work = runAll(programs, { cwd: process.cwd(), limit: 1 })
  const message = await work.then(() => '', String)
  expect(message).toMatch(/exit code 1\none out\n+one err\n[^]*\n\n[^]*exit code 3\nthree err/)
  expect(message).not.toContain('fine')
})
